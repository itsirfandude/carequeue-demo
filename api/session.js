import { CLINIC_ID, timingSafeEqualText, hasStaffSession, setSessionCookie, clearSessionCookie, json, bodyJson, errorMessage } from '../lib/server.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return json(res, 200, { authenticated: hasStaffSession(req, CLINIC_ID) });
  if (req.method === 'DELETE') { clearSessionCookie(res); return json(res, 200, { authenticated: false }); }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST, DELETE'); return json(res, 405, { error: 'Method not allowed.' }); }
  try {
    if (!process.env.STAFF_PIN || !process.env.SESSION_SECRET) return json(res, 503, { error: 'Set STAFF_PIN and SESSION_SECRET in the server environment first.' });
    const body = await bodyJson(req);
    if (!timingSafeEqualText(body.pin || '', process.env.STAFF_PIN)) return json(res, 401, { error: 'That staff PIN did not match.' });
    setSessionCookie(res, CLINIC_ID);
    return json(res, 200, { authenticated: true });
  } catch (error) { return json(res, 500, { error: errorMessage(error) }); }
}
