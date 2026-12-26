import { neon } from '@neondatabase/serverless';
import { json } from '../lib/server.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { ok: false, error: 'Method not allowed.' });
  }
  if (!process.env.DATABASE_URL) return json(res, 503, { ok: false, database: 'missing' });
  try {
    const sql = neon(process.env.DATABASE_URL);
    const [result] = await sql`SELECT
      to_regclass($$public.queue_days$$) IS NOT NULL AS queue_days,
      to_regclass($$public.queue_patients$$) IS NOT NULL AS queue_patients,
      to_regprocedure($$public.tokenq_advance(text,date)$$) IS NOT NULL AS advance_function,
      to_regprocedure($$public.tokenq_reset_demo(text,date,text,boolean)$$) IS NOT NULL AS reset_function`;
    const schemaReady = result?.queue_days && result?.queue_patients && result?.advance_function && result?.reset_function;
    if (!schemaReady) return json(res, 503, { ok: false, database: 'connected', schema: 'incomplete' });
    return json(res, 200, { ok: true, database: 'connected', schema: 'ready' });
  } catch (error) {
    return json(res, 503, {
      ok: false,
      database: 'query-failed',
      errorName: error?.name || 'Error',
      code: typeof error?.code === 'string' ? error.code : null,
      causeCode: typeof error?.cause?.code === 'string' ? error.cause.code : null
    });
  }
}
