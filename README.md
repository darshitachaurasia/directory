# Buildemics Student Research Directory

A server-rendered Node.js directory with SQLite persistence, open signup, editable AI-generated profiles and explicit publication consent. The nine initial profiles are fictional.

## Run and verify

Use Node.js 24 or newer. From this directory:

```sh
npm ci
npm test
npm start
```

Open http://localhost:3000. Set `NVIDIA_API_KEY` in the server environment or the local, Git-ignored `.env` file to enable generation. `NVIDIA_MODEL` defaults to `nvidia/nemotron-3.5-bolt-e4b`. The server extracts text from text-based PDFs locally and sends the text and project notes to NVIDIA. For scanned PDFs, paste the text into project notes. The app stores the editable result in SQLite and discards raw uploads. Links in project notes are treated as text.

The HTTP integration test checks signup, sign-in, password-backed sessions, filters, consent before publishing, school visibility, draft isolation, server-rendered structured data and removal from the sitemap and llms.txt after consent withdrawal. To also run the live NVIDIA test with a fictional PDF, set `TEST_NVIDIA_LIVE=1` and `NVIDIA_API_KEY` before running `npm test`.

## Returning students

My profile starts with an optional résumé PDF. Review proposed changes inline, then edit the extracted fields. Add a separate project entry for each piece of work. Each entry accepts multiple web links, a description, pasted README text, or a file. Markdown and plain text load locally, while PDFs use NVIDIA extraction. Preview alongside the editor, save a private draft, and publish to the existing public URL. Raw PDFs are discarded.

## Architecture

- `server.js` implements HTTP routing, scrypt password hashing, opaque sessions and SQLite persistence. Private drafts and published snapshots are stored separately. Withdrawing consent clears the published snapshot immediately.
- `ai.js` accepts a PDF resume and optional PDF, plain text or Markdown project file and notes. It requests JSON from the NVIDIA chat completions API and validates suggested additions. Students review editable suggestions before adding them to a private draft. Existing biographical fields are preserved.
- `views.js` renders the directory and profile pages on the server. Each public profile has a stable URL, canonical metadata and schema.org Person JSON-LD. Search crawlers can follow ordinary links, robots.txt and the XML sitemap. The plain-text llms.txt links to the same consented profiles.
- `feature.js` is an operator-only command. After verifying programme completion, run `node feature.js <account-email> on` against the app's data volume. Run it with `off` to remove the badge. Featured entries sort first.

## Hosting

Deploy the Dockerfile as a single instance on a container host with a persistent writable disk. Set `DATA_DIR` to the disk mount, `PUBLIC_ORIGIN` to the exact public HTTPS origin, and `NVIDIA_API_KEY` through the host's secret interface. The app listens on `PORT` (3000 by default) and uses secure cookies in production. Keep the SQLite volume attached during deployments and back it up. Open signup removes the need to share login credentials.

## One-minute walkthrough outline

- 0–10 seconds: Sign in with a demo account, open My profile and show that the profile starts private.
- 10–20 seconds: Opt into the public directory, choose a fictional resume and add one project description.
- 20–35 seconds: Generate a draft, then show the populated fields and edit the headline. Trim provider wait time during editing if needed.
- 35–48 seconds: Hide the school and publish. Open the profile in a signed-out window.
- 48–60 seconds: Search by the project's skill, open the unique profile URL, then name the crawler files and Person JSON-LD.

## What I would build next with one more week

Add semantic search to surface related projects when visitors use different wording.
Add verified programme membership and an operator dashboard for researcher badges.
Evaluate extraction accuracy on anonymized resumes and add field-level source references.
