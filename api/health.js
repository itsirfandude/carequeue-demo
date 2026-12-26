import { neon } from '@neondatabase/serverless';
import { DEMO_PATIENT_HASH, json } from '../lib/server.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { ok: false, error: 'Method not allowed.' });
  }
  if (!process.env.DATABASE_URL) return json(res, 503, { ok: false, database: 'missing' });
  let step = 'connect';
  try {
    const sql = neon(process.env.DATABASE_URL);
    const [result] = await sql`SELECT
      to_regclass($$public.queue_days$$) IS NOT NULL AS queue_days,
      to_regclass($$public.queue_patients$$) IS NOT NULL AS queue_patients,
      to_regprocedure($$public.tokenq_advance(text,date)$$) IS NOT NULL AS advance_function,
      to_regprocedure($$public.tokenq_reset_demo(text,date,text,boolean)$$) IS NOT NULL AS reset_function`;
    const schemaReady = result?.queue_days && result?.queue_patients && result?.advance_function && result?.reset_function;
    if (!schemaReady) return json(res, 503, { ok: false, database: 'connected', schema: 'incomplete' });
    const clinicId = process.env.CLINIC_ID || 'meadow-care-demo';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: process.env.CLINIC_TIMEZONE || 'Asia/Kolkata',
      year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((item) => [item.type, item.value]));
    const day = `${values.year}-${values.month}-${values.day}`;
    step = 'ensure-day';
    const inserted = await sql`INSERT INTO queue_days
      (clinic_id, queue_date, current_token, next_token, queue_status, average_minutes, completed_before)
      VALUES (${clinicId}, ${day}, 0, 1, 'OPEN', 5, 0)
      ON CONFLICT (clinic_id, queue_date) DO NOTHING RETURNING clinic_id`;
    if (inserted.length && process.env.DEMO_MODE === 'true') {
      step = 'seed-demo';
      await sql`SELECT tokenq_reset_demo(${clinicId}, ${day}, ${DEMO_PATIENT_HASH}, false)`;
    }
    step = 'read-queue-day';
    const [queueDay] = await sql`SELECT queue_status, current_token, average_minutes
      FROM queue_days WHERE clinic_id=${clinicId} AND queue_date=${day}`;
    if (!queueDay) return json(res, 503, { ok: false, database: 'connected', schema: 'ready', queue: 'day-missing' });
    step = 'read-queue-counts';
    await sql`SELECT count(*) FILTER (WHERE status IN ('Waiting','Called'))::integer AS waiting_count,
      count(*) FILTER (WHERE status='Completed')::integer AS completed_count
      FROM queue_patients WHERE clinic_id=${clinicId} AND queue_date=${day}`;
    step = 'read-demo-availability';
    await sql`SELECT EXISTS(SELECT 1 FROM queue_patients WHERE clinic_id=${clinicId}
      AND queue_date=${day} AND token=23 AND patient_name='Demo Patient'
      AND status IN ('Waiting','Called')) AS available`;
    return json(res, 200, { ok: true, database: 'connected', schema: 'ready', queue: 'ready' });
  } catch (error) {
    const safeMessage = String(error?.message || '')
      .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[connection hidden]')
      .slice(0, 160);
    return json(res, 503, {
      ok: false,
      step,
      database: 'query-failed',
      errorName: error?.name || 'Error',
      message: safeMessage,
      code: typeof error?.code === 'string' ? error.code : null,
      causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null
    });
  }
}
