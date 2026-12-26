# TOKENQ — Digital Queue for Clinics

TOKENQ now has a browser client, Vercel serverless API, and Postgres-backed queue. Reception, doctor, and patient pages on different devices read the same clinic/day queue. Browser clients refresh it every 2.5 seconds. Staff pages require a server-checked PIN. Patient status lookups use a random private key; the database stores only its hash.

## What you need

- Node.js 24.x (the project is pinned to match Vercel Functions)
- A Neon Postgres database
- A Vercel account for hosted deployment

The demo uses one clinic configured by `CLINIC_ID`. The tables include a clinic id on every queue row so a later multi-clinic version can isolate each clinic’s data.

## Set up the database

1. Create a Postgres project in Neon and copy its pooled connection string.
2. Open Neon’s SQL Editor and run the complete [`db/schema.sql`](db/schema.sql) file.
3. The API creates today’s queue on first use. With `DEMO_MODE=true`, it loads #18 Ravi Kumar as serving and #19 Priya, #20 Mohammed (walk-in), #21 Lakshmi, #22 Arun, and #23 Demo Patient as waiting.

## Run locally

1. Run `npm install` in this folder.
2. Keep the Neon-generated `.env.local` database entries. Add `CLINIC_ID=meadow-care-demo`, `CLINIC_TIMEZONE=Asia/Kolkata`, `STAFF_PIN`, `SESSION_SECRET`, and `DEMO_MODE=true` to `.env.local`. Choose a private demo PIN; generate the session secret with `openssl rand -hex 32`. Keep `.env.local` private.
3. Run `npm run local` and open the local URL printed by Vercel CLI. This script is named `local` so Vercel does not interpret `vercel dev` as the project's own development command and recursively invoke it.
4. Patient view is public. Reception and Doctor view ask for the `STAFF_PIN` value. The PIN is shared by staff for this demo.
5. Use **Reset demo** while signed in to restore the demo queue.

`DEMO_MODE=true` restores a sample queue when a clinic/day queue is first created. Set it to `false` for an empty queue on newly created days.

## Deploy to Vercel

1. Push the project to a Git repository and import it in Vercel.
2. In Vercel Project Settings → Environment Variables, add `DATABASE_URL`, `CLINIC_ID`, `CLINIC_TIMEZONE`, `STAFF_PIN`, `SESSION_SECRET`, and `DEMO_MODE`. Use the same `CLINIC_ID` as the `CLINIC.id` value near the top of `app.js`.
3. Keep `DATABASE_URL`, `STAFF_PIN`, and `SESSION_SECRET` as server environment variables. Do not prefix them with `VITE_` or expose them in browser code.
4. Deploy. Vercel serves `index.html` and builds `api/queue.js` and `api/session.js` as Node.js functions. The frontend entry point remains `index.html`.

For a local CLI deployment, run `npm run deploy` after `npx vercel login` and project linking. Add the same environment variables to the Vercel project first.

## Customize the clinic

Edit `CLINIC` near the top of `app.js`: `id`, `name`, `doctor`, `specialty`, `address`, `days`, `hours`, and `whatsapp`. Also set `CLINIC_ID` to match the `id`. `CLINIC_TIMEZONE` controls which clinic-local date receives bookings. The default is `Asia/Kolkata`. WhatsApp links open a chat; automated notifications are not implemented.

Edit the demo patients in `db/schema.sql` inside `tokenq_reset_demo`. The reset operation restores the demo queue. The receptionist can adjust the average consultation time while using the app.

## Architecture and privacy

- `index.html`, `styles.css`, and `app.js` are the responsive browser client.
- `api/queue.js` serves queue reads and actions.
- `api/session.js` creates/clears the signed staff session cookie.
- `lib/server.js` contains database, date, session, and request helpers.
- `db/schema.sql` defines the tenant-scoped Postgres tables and atomic next-patient function.

Online booking collects name and mobile number. Patient pages receive only their own status, counts, and wait estimate. Full queue names and phone numbers require the HttpOnly staff session. The database stores patient details for the configured clinic; configure retention and staff identity controls before real clinic use. The shared PIN and serverless polling are suitable for this prototype, not a finished production access-control system. There is no automated WhatsApp integration.

Queue actions run through the API and Postgres rather than browser-local data. Token allocation increments a clinic/day counter atomically. The **Next patient** database function locks that queue row so concurrent presses advance only one patient at a time.
