# CareQueue clinic demo

A mobile-first digital token and queue demo for a single clinic. The public patient view, receptionist desk, and doctor view share one queue in the current browser. Queue data is saved to `localStorage` and is separated by the clinic id in `app.js`.

## Run locally

1. Install Node.js if it is not already installed.
2. From this folder run `npx serve .` (or `python3 -m http.server 8000`).
3. Open the local URL shown in the terminal (for Python, `http://localhost:8000`).
4. Use the three navigation buttons to switch between patient, reception, and doctor views. “Live demo ↻” restores the sample queue.

There is no build step or package install. The app is plain HTML, CSS, and JavaScript.

## Deploy to Vercel

1. Put this folder in a Git repository and push it to GitHub, GitLab, or Bitbucket.
2. In Vercel, choose **Add New → Project** and import that repository.
3. For a static site, leave the framework preset as **Other**. Leave the build command and output directory blank; the app is served from the project root. If Vercel requires an output directory, use `.`.
4. Select **Deploy**. The entry page is `index.html` at the project root.

You can also install the Vercel CLI and run `vercel` from this directory, then `vercel --prod` when ready.

## Customize for a clinic

Edit the `CLINIC` object near the top of `app.js`: `name`, `doctor`, `specialty`, `address`, `days`, `hours`, `whatsapp`, and `averageMinutes`. Use an international WhatsApp number with digits only, including country code (for example, India `91` + the number). The WhatsApp controls open a prefilled chat; automated notifications are not included.

Change the sample names, tokens, masked phone values, and booking times in `initialPatients` in `app.js`. Change `id` to a unique clinic identifier for each clinic. This keeps demos in separate browser storage namespaces. Clear the browser’s site data or press the reset control to restore demo data.

## Structure and future backend

- `index.html` — app entry point and view markup.
- `styles.css` — responsive styles.
- `app.js` — clinic configuration, queue rules, rendering, and current local-storage adapter.

Queue operations are kept in `app.js` and read/write through `loadState` and `save`. Replace those persistence functions with API calls when adding a backend. A production multi-clinic service should authorize every request against a clinic id and isolate patient records server-side; browser storage here is only for a shared-device demo and does not sync across devices. It contains no automated WhatsApp integration.

Patient phone numbers entered by patients are shown only in their local queue row and stored in this browser. The preloaded sample numbers are masked.
