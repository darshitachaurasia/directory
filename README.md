# Buildemics Student Research Directory

**Live Demo:** `<your-deployed-url>`  
*(Open signup is enabled — create any account immediately to test the full flow, or browse the 9 seeded student profiles without logging in.)*

A server-rendered Node.js public directory with MongoDB Atlas persistence, open signup, AI-generated editable profiles, per-field privacy controls, and explicit publication consent.

## Key Features & Assignment Alignment

- **Consent-First Privacy & Draft Isolation:** Profiles start private. Private drafts and published snapshots are stored separately in MongoDB; withdrawing consent immediately clears the public snapshot and removes the profile from search, `/sitemap.xml`, and `/llms.txt`.
- **Per-Field Visibility Controls:** Students can toggle public visibility for individual fields (such as school or links). Display name remains visible and account email is never exposed publicly.
- **AI Profile & Project Extraction (`src/ai.js`):** Extracts text locally from text-based PDFs and combines it with Markdown/text project files and notes to generate structured JSON profiles via NVIDIA's chat completions API. Deduplicates repeated acronyms/date ranges, preserves existing bio fields, and discards raw uploads after processing.
- **Featured Researchers (`scripts/feature.js`):** CLI admin utility (`node feature.js <email> on|off`) to toggle the **Buildemics Researcher** badge and prioritize programme alumni at the top of directory results.
- **Brand & Seed Data:** Built with the Buildemics palette (`#5C1FD0` Spark, `#2F1AA3` Deep, `#BA8CEE` Lilac, `#F1F5F6` Chalk, `#F4F2FF` Lavender) and Inter typography, pre-populated with 9 fictional student profiles.

## LLM-Indexability & Discoverability

Beyond the baseline requirements, the directory is structured so both traditional crawlers and AI search engines (ChatGPT, Perplexity, Google AI) can reliably parse and cite profiles:

- **Zero-JS Server-Rendered HTML:** All directory listings and profile pages are rendered directly on the server (`src/views.js`) with semantic HTML and clean, stable profile URLs.
- **Structured Data (`schema.org/Person`):** Every public profile embeds valid JSON-LD `Person` metadata (name, affiliation, skills/knowsAbout, projects, and canonical URL).
- **Crawler & AI Discovery Endpoints:** Exposes `/robots.txt`, dynamic `/sitemap.xml`, and `/llms.txt`—all dynamically synced with active publication consent so unconsented or unpublished profiles are immediately excluded.
- **Canonical URLs & Dynamic Open Graph Cards:** Includes canonical `<link>` tags and server-generated, profile-specific PNG social preview images (`src/og-image.js`) alongside a one-click share button.
- **Accent- & Punctuation-Normalized Search:** Ranks direct name, subject, and headline matches ahead of secondary keyword matches across skills, grades, and projects.

## Architecture

- **`src/server.js`** — HTTP routing, `scrypt` password hashing, opaque session cookies, and Vercel-compatible request handling.
- **`src/storage.js`** — MongoDB Atlas persistence, cached serverless connections, indexes, seed profiles, and an in-memory test store.
- **`src/ai.js`** — Local PDF text extraction, NVIDIA Chat Completions integration (`nvidia/nemotron-3.5-bolt-e4b` default), JSON schema validation, and profile normalization.
- **`src/views.js`** — Server-side HTML rendering, search ranking, JSON-LD injection, `/sitemap.xml`, and `/llms.txt`.
- **`src/og-image.js`** — Dynamic PNG Open Graph preview generator per public profile.
- **`scripts/feature.js`** — Operator CLI script for granting or revoking the Buildemics Researcher badge.

## Project Layout

- `src/` — Server, AI, profile, storage, rendering, and image-generation modules.
- `public/` — Browser JavaScript and stylesheet served to visitors.
- `tests/` — AI and HTTP integration tests.
- `scripts/` — Operator and database migration utilities.
- `vercel.json` — Routes all paths to the server-rendered Node.js handler.
- Root `server.js`, `feature.js`, and `migrate-mongo.js` remain thin launchers for existing commands.

## Run & Verify Locally

Requires **Node.js 24+**.

Set `MONGODB_URI` to your MongoDB Atlas connection string. `MONGODB_DB_NAME` is optional and defaults to `buildemics_directory`. On Vercel, the public origin is derived from its deployment URL; set `PUBLIC_ORIGIN` to your HTTPS custom domain when using one. Other production hosts need `PUBLIC_ORIGIN`; AI profile extraction uses `NVIDIA_API_KEY`. Tests use an in-memory store when `MONGODB_URI` is unset.

```sh
npm ci
npm test
npm start
```

For Vercel, import the repository, keep the included `vercel.json` routing, and configure `MONGODB_URI`, `MONGODB_DB_NAME` (optional), and `NVIDIA_API_KEY` in the project’s Environment Variables settings. Add `PUBLIC_ORIGIN` there for a custom domain. Do not commit `.env` or paste secret values into source files.

To move an existing local SQLite database into Atlas, set `SQLITE_SOURCE` to its path (default `data/directory.sqlite`) and run `node migrate-mongo.js` with `MONGODB_URI` set. Active sessions are imported with accounts and the source database is left untouched.
```

