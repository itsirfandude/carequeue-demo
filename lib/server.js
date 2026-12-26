import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';

const CLINIC_ID = process.env.CLINIC_ID || 'meadow-care-demo';
const DEMO_PATIENT_KEY = 'tokenq-demo-patient-23';
const DEMO_PATIENT_HASH = hashKey(DEMO_PATIENT_KEY);

function hashKey(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}
function database() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_NOT_CONFIGURED');
  return neon(process.env.DATABASE_URL);
}
function today() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.CLINIC_TIMEZONE || 'Asia/Kolkata',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function timingSafeEqualText(a, b) {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function signSession(clinicId) {
  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 12;
  const body = `${clinicId}:${exp}`;
  const sig = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(body).digest('base64url');
  return `${exp}.${sig}`;
}
function hasStaffSession(req, clinicId = CLINIC_ID) {
  if (!process.env.SESSION_SECRET) return false;
  const cookie = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('tokenq_staff='));
  if (!cookie) return false;
  const token = decodeURIComponent(cookie.slice('tokenq_staff='.length));
  const [expRaw, sig] = token.split('.'); const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000) || !sig) return false;
  const expected = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(`${clinicId}:${exp}`).digest('base64url');
  return timingSafeEqualText(sig, expected);
}
function setSessionCookie(res, clinicId) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `tokenq_staff=${encodeURIComponent(signSession(clinicId))}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200${secure}`);
}
function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `tokenq_staff=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
}
function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.end(JSON.stringify(data));
}
function bodyJson(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let raw = ''; req.on('data', chunk => { raw += chunk; if (raw.length > 16_384) reject(new Error('BODY_TOO_LARGE')); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('INVALID_JSON')); } });
    req.on('error', reject);
  });
}
function clinicMatches(value) { return !value || value === CLINIC_ID; }

async function ensureDay(sql, clinicId, day) {
  const inserted = await sql`INSERT INTO queue_days (clinic_id, queue_date, current_token, next_token, queue_status, average_minutes, completed_before)
    VALUES (${clinicId}, ${day}, 0, 1, 'OPEN', 5, 0) ON CONFLICT (clinic_id, queue_date) DO NOTHING RETURNING clinic_id`;
  if (inserted.length && process.env.DEMO_MODE === 'true') await sql`SELECT tokenq_reset_demo(${clinicId}, ${day}, ${DEMO_PATIENT_HASH}, false)`;
}
async function resetDemo(sql, clinicId, day) {
  await sql`SELECT tokenq_reset_demo(${clinicId}, ${day}, ${DEMO_PATIENT_HASH}, true)`;
}
async function advance(sql, clinicId, day) {
  const result = await sql`SELECT * FROM tokenq_advance(${clinicId}, ${day})`;
  return result[0] || null;
}
function errorMessage(error) {
  if (error?.message === 'DATABASE_NOT_CONFIGURED') return 'Database is not configured. Add DATABASE_URL and run db/schema.sql.';
  if (error?.message === 'BODY_TOO_LARGE') return 'Request is too large.';
  return 'Queue service unavailable. Check the database setup and try again.';
}

export { CLINIC_ID, DEMO_PATIENT_KEY, DEMO_PATIENT_HASH, hashKey, database, today, timingSafeEqualText,
  hasStaffSession, setSessionCookie, clearSessionCookie, json, bodyJson, clinicMatches, ensureDay, resetDemo, advance, errorMessage };
