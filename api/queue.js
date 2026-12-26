import { CLINIC_ID, DEMO_PATIENT_KEY, hashKey, database, today, hasStaffSession, json, bodyJson,
  clinicMatches, ensureDay, resetDemo, advance, errorMessage } from '../lib/server.js';

function localTime() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: process.env.CLINIC_TIMEZONE || 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date());
}
function activeStatus(status) { return status === 'Waiting' || status === 'Called'; }
async function getState(sql, clinicId, day, staff, token, key) {
  const [days] = await sql`SELECT * FROM queue_days WHERE clinic_id=${clinicId} AND queue_date=${day}`;
  if (!days) throw new Error('QUEUE_DAY_MISSING');
  const [counts] = await sql`SELECT
    count(*) FILTER (WHERE status IN ('Waiting','Called'))::integer AS waiting_count,
    count(*) FILTER (WHERE status='Completed')::integer AS completed_count
    FROM queue_patients WHERE clinic_id=${clinicId} AND queue_date=${day}`;
  let patient = null; let patientAhead = 0;
  if (token && key) {
    const [own] = await sql`SELECT token, patient_name, patient_type, status FROM queue_patients
      WHERE clinic_id=${clinicId} AND queue_date=${day} AND token=${Number(token)} AND patient_key_hash=${hashKey(key)} LIMIT 1`;
    if (own) {
      patient = { token: own.token, name: own.patient_name, type: own.patient_type, status: own.status };
      const [ahead] = await sql`SELECT count(*)::integer AS n FROM queue_patients
        WHERE clinic_id=${clinicId} AND queue_date=${day} AND token < ${own.token} AND status IN ('Waiting','Called')`;
      patientAhead = ahead.n;
    }
  }
  if (staff) {
    const patients = await sql`SELECT token, patient_name AS name, phone, reason_for_visit AS reason, booked_time AS time,
      patient_type AS type, status FROM queue_patients WHERE clinic_id=${clinicId} AND queue_date=${day} ORDER BY token`;
    const [current] = await sql`SELECT patient_name AS name FROM queue_patients
      WHERE clinic_id=${clinicId} AND queue_date=${day} AND token=${days.current_token} LIMIT 1`;
    return { clinicId, day, queueStatus: days.queue_status, currentToken: days.current_token,
      currentName: current?.name || (days.current_token ? 'Previous patient' : 'No patient waiting'),
      averageMinutes: days.average_minutes, waitingCount: counts.waiting_count,
      completedCount: days.completed_before + counts.completed_count, patients, patient, patientAhead, demoPatientAvailable: false };
  }
  const [demo] = await sql`SELECT EXISTS(SELECT 1 FROM queue_patients WHERE clinic_id=${clinicId} AND queue_date=${day} AND token=23 AND patient_name='Demo Patient' AND status IN ('Waiting','Called')) AS available`;
  return { clinicId, day, queueStatus: days.queue_status, currentToken: days.current_token,
    currentName: '', averageMinutes: days.average_minutes, waitingCount: counts.waiting_count,
    patient, patientAhead, demoPatientAvailable: demo.available };
}

export default async function handler(req, res) {
  const clinicId = req.method === 'GET' ? String(req.query?.clinicId || CLINIC_ID) : String((req.body || {}).clinicId || CLINIC_ID);
  if (!clinicMatches(clinicId)) return json(res, 404, { error: 'Clinic not found.' });
  if (!['GET','POST'].includes(req.method)) { res.setHeader('Allow', 'GET, POST'); return json(res, 405, { error: 'Method not allowed.' }); }
  try {
    const sql = database(); const day = today(); await ensureDay(sql, clinicId, day);
    if (req.method === 'GET') {
      const staff = hasStaffSession(req, clinicId);
      const token = Number(req.query?.token) || null; const key = String(req.headers['x-patient-key'] || '');
      if (key && key !== DEMO_PATIENT_KEY && key.length < 32) return json(res, 400, { error: 'Invalid patient key.' });
      return json(res, 200, await getState(sql, clinicId, day, staff, token, key));
    }
    const body = await bodyJson(req); const action = String(body.action || '');
    if (action !== 'join' && !hasStaffSession(req, clinicId)) return json(res, 401, { error: 'Reception access is required.' });

    if (action === 'join') {
      const walkin = Boolean(body.walkin);
      if (walkin && !hasStaffSession(req, clinicId)) return json(res, 401, { error: 'Reception access is required.' });
      const name = String(body.name || '').trim(); const phone = String(body.phone || '').trim();
      const reason = String(body.reason || '').trim().slice(0, 90) || null;
      const key = String(body.patientKey || '');
      if (name.length < 1 || name.length > 60 || !/^[+0-9 ()-]{8,18}$/.test(phone)) return json(res, 400, { error: 'Enter a name and a valid mobile number.' });
      if (!walkin && key.length < 32) return json(res, 400, { error: 'Could not create a private queue link. Please try again.' });
      const allocated = await sql`UPDATE queue_days SET next_token=next_token+1
        WHERE clinic_id=${clinicId} AND queue_date=${day} AND (${walkin} OR queue_status='OPEN')
        RETURNING next_token-1 AS token`;
      if (!allocated.length) {
        const [d] = await sql`SELECT queue_status FROM queue_days WHERE clinic_id=${clinicId} AND queue_date=${day}`;
        return json(res, 409, { error: d?.queue_status === 'PAUSED' ? 'The queue is paused. Please try again shortly.' : "Today's queue is currently closed." });
      }
      const token = Number(allocated[0].token);
      const [created] = await sql`INSERT INTO queue_patients (clinic_id, queue_date, token, patient_name, phone, reason_for_visit, booked_time, patient_type, status, patient_key_hash)
        VALUES (${clinicId}, ${day}, ${token}, ${name}, ${phone}, ${reason}, ${localTime()}, ${walkin ? 'Walk-in' : 'Online'}, 'Waiting', ${walkin ? null : hashKey(key)})
        RETURNING token, patient_name AS name, patient_type AS type, status`;
      return json(res, 201, { patient: created, patientKey: walkin ? null : key });
    }
    if (action === 'next') {
      const result = await advance(sql, clinicId, day);
      return json(res, 200, { ok: true, currentToken: result?.current_token || 0, currentName: result?.current_name || '' });
    }
    if (action === 'status') {
      const token = Number(body.token); const status = String(body.status || '');
      if (!Number.isInteger(token) || token < 1 || !['Called','Serving','Completed','Skipped','Waiting'].includes(status)) return json(res, 400, { error: 'Invalid patient status change.' });
      const [exists] = await sql`SELECT token FROM queue_patients WHERE clinic_id=${clinicId} AND queue_date=${day} AND token=${token}`;
      if (!exists) return json(res, 404, { error: 'Patient token not found.' });
      if (status === 'Serving') await sql`UPDATE queue_patients SET status='Completed' WHERE clinic_id=${clinicId} AND queue_date=${day} AND status='Serving' AND token<>${token}`;
      const [updated] = await sql`UPDATE queue_patients SET status=${status} WHERE clinic_id=${clinicId} AND queue_date=${day} AND token=${token} RETURNING token`;
      if (status === 'Serving') await sql`UPDATE queue_days SET current_token=${token} WHERE clinic_id=${clinicId} AND queue_date=${day}`;
      return json(res, 200, { ok: true, token: updated.token, status });
    }
    if (action === 'average') {
      const minutes = Number(body.minutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) return json(res, 400, { error: 'Average consultation time must be 1–60 minutes.' });
      await sql`UPDATE queue_days SET average_minutes=${minutes} WHERE clinic_id=${clinicId} AND queue_date=${day}`;
      return json(res, 200, { ok: true });
    }
    if (action === 'queue-status') {
      const status = String(body.status || '');
      if (!['OPEN','PAUSED','CLOSED'].includes(status)) return json(res, 400, { error: 'Invalid queue status.' });
      await sql`UPDATE queue_days SET queue_status=${status} WHERE clinic_id=${clinicId} AND queue_date=${day}`;
      return json(res, 200, { ok: true, queueStatus: status });
    }
    if (action === 'reset-demo') {
      await resetDemo(sql, clinicId, day);
      return json(res, 200, { ok: true });
    }
    return json(res, 400, { error: 'Unknown queue action.' });
  } catch (error) {
    console.error('TOKENQ_QUEUE_ERROR', {
      name: error?.name || 'Error',
      code: typeof error?.code === 'string' ? error.code : null,
      causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null
    });
    const status = error?.message === 'DATABASE_NOT_CONFIGURED' ? 503 : 500;
    return json(res, status, { error: errorMessage(error) });
  }
}
