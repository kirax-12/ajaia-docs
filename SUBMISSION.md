# Submission — Ajaia Docs

**Live product URL: https://ajaia-docs-mu-five.vercel.app** (Vercel, root directory `app2/`, database: Turso — see `app2/DEPLOY-NOTES.md`)

A full-stack collaborative document editor (a slice of Google Docs):
accounts, rich-text editing with autosave, file import, and role-based
sharing with server-side permission enforcement.

## Test accounts (seeded on first boot)

| Email            | Password   | Persona            |
|------------------|------------|--------------------|
| demo@ajaia.test  | demo1234   | Demo User (owner)  |
| rani@ajaia.test  | rani1234   | Rani               |
| bimo@ajaia.test  | bimo1234   | Bimo               |

Registration is also open from the sign-in page.

## Run it locally

```bash
cd app
npm install
npm start          # http://localhost:3000  (PORT env overrides)
npm test           # 12 integration tests, node:test
```

Requirements: Node.js 20+ (developed and tested on Node 24). No build
step, no environment variables required; the SQLite database is created
at `app/data/app.db` on first boot.

## Included in this submission

- [x] `app/server.js` — Express API: auth (scrypt + session cookie),
      documents CRUD, sharing/revocation, import, permission middleware
- [x] `app/public/` — login/register, dashboard ("My documents" +
      "Shared with me"), rich-text editor (toolbar, autosave indicator,
      share dialog, import-into-document), one shared stylesheet
- [x] SQLite persistence (`node:sqlite`) with seeded users on boot
- [x] `app/tests/app.test.js` — 12 passing integration tests + entry file
- [x] `README.md` — overview, setup, seeded accounts, limits, structure
- [x] `ARCHITECTURE.md` — diagram, data model, request flow, tradeoffs
- [x] `AI-WORKFLOW.md` — how AI was used, what was rejected, verification
- [x] `app/package.json` — `npm start` / `npm test` scripts
- [x] `app/.gitignore` — node_modules, data/

## Working (verified by tests + smoke test)

- Register / login / logout; wrong password → 401; duplicate email → 409
- Create, rename, delete (owner only); empty title → "Untitled document"
- Rich text: bold, italic, underline, H1–H3, normal text, bullet/numbered
  lists; formatting preserved across save/reopen
- Autosave (debounced) with "Saving… / Saved HH:MM:SS" indicator
- Import `.txt` / `.md` from the dashboard (new document) and into an open
  document (append); unsupported types → clear 400 error
- Share by email as Editor or Viewer; unknown email → 404
- Viewer: read-only UI **and** API-enforced (PUT → 403)
- Editor: can edit content; rename/delete/share → 403
- Non-shared user opening a document → 403; owner can revoke access
- Data survives a server restart (SQLite file; covered by a test)

## Incomplete / known limits

- Sessions are in-memory: a server restart logs everyone out (documents
  and accounts persist).
- Markdown support is a small subset (headings, lists, paragraphs), not
  full CommonMark.
- The editor uses `document.execCommand` (deprecated but universally
  supported) — a deliberate tradeoff for a dependency-free frontend.

## What's next

- Real-time co-editing (WebSockets + CRDT), presence and live cursors
- Comments and version history
- Persistent session store; password reset
- Full Markdown parser; export to `.md` / PDF
