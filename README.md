# Ajaia Docs

A small, working slice of Google Docs: a full-stack collaborative document
editor with accounts, rich-text editing, file import, and role-based sharing
(Owner / Editor / Viewer) with server-side permission enforcement.

Built for the Ajaia "AI-Native Full Stack Product Engineer" assessment.

## Features

- **Auth** — sign in, register (email + name + password, validated), log out.
  Passwords are hashed with Node's `crypto.scrypt`; sessions are random-token
  cookies backed by an in-memory session store.
- **Documents** — create, rename, delete (owner only), and a dashboard with
  two sections: **My documents** and **Shared with me**.
- **Rich-text editor** — Bold, Italic, Underline, H1 / H2 / H3 / Normal text,
  bullet and numbered lists, in a Google-Docs-like layout (top bar, toolbar,
  centered page). Built on `contenteditable` + `document.execCommand` — no
  editor library, no build step.
- **Autosave** — edits save automatically (debounced) with a visible save
  state: `Saving…` / `Saved HH:MM:SS`. Content is stored as HTML in SQLite
  and formatting is preserved on reopen.
- **File import** — from the dashboard, upload a `.txt` or `.md` file to
  create a document (title = filename; Markdown headings/lists converted to
  HTML). Inside the editor, "Import into document" appends a file's content
  to the current document. Other file types are rejected with a clear error.
- **Sharing** — owners share by email with an **Editor** or **Viewer** role.
  Viewers get a read-only editor (contenteditable off, toolbar hidden) and
  the API rejects their writes with 403. Editors can change content but
  cannot rename, delete, or share. Owners can revoke access at any time.
  Every document route checks permissions on the server.
- **Persistence** — everything lives in a SQLite file (`app/data/app.db`),
  created and seeded on first boot; data survives restarts.

## Tech stack

| Layer    | Choice                                             |
|----------|----------------------------------------------------|
| Runtime  | Node.js 20+ (developed on Node 24)                 |
| Server   | Express 4                                          |
| Database | SQLite via the built-in `node:sqlite` (see note)   |
| Frontend | Vanilla HTML/CSS/JS, served statically by Express  |
| Auth     | Session cookie + `crypto.scrypt` password hashing  |
| Tests    | `node:test` integration tests over real HTTP       |

> **Note on the database driver:** the plan was `better-sqlite3`, but its
> native build (node-gyp) fails on this machine's Node 24 toolchain. The app
> therefore uses Node's built-in `node:sqlite` module, which exposes the
> same synchronous prepared-statement API shape and needs no native build.
> See `ARCHITECTURE.md` for details.

## Local setup

```bash
cd app
npm install
npm start
```

Then open <http://localhost:3000> (port is `process.env.PORT` or 3000).

Run the tests:

```bash
cd app
npm test
```

## Seeded accounts

Created automatically on first boot:

| Email            | Password   | Persona            |
|------------------|------------|--------------------|
| demo@ajaia.test  | demo1234   | Demo User (owner)  |
| rani@ajaia.test  | rani1234   | Rani               |
| bimo@ajaia.test  | bimo1234   | Bimo               |

You can also register new accounts from the sign-in page.

## File-type limits

- Import accepts **`.txt`** and **`.md` / `.markdown`** only, up to the
  server's 2 MB JSON body limit. Anything else returns HTTP 400 with
  `Unsupported file type. Supported types: .txt and .md`.
- Markdown support is a deliberate small subset: `#`–`###` headings,
  `-`/`*` bullet lists, `1.` numbered lists, and paragraphs.

## Project structure

```
ajaia-dev/
├── README.md / ARCHITECTURE.md / AI-WORKFLOW.md / SUBMISSION.md
└── app/
    ├── package.json
    ├── server.js          # Express app: DB, auth, permissions, API routes
    ├── public/
    │   ├── login.html / login.js       # sign in + register
    │   ├── index.html / dashboard.js   # document lists, create, import
    │   ├── editor.html / editor.js     # rich-text editor, autosave, sharing
    │   └── styles.css                  # all styling, one file
    ├── tests/
    │   ├── app.test.js     # API integration tests (12 tests)
    │   └── index.js        # entry so `node --test tests/` resolves
    └── data/               # app.db created here on boot (gitignored)
```

## What is partial / what's next

- **Real-time collaboration** (live cursors, operational transform / CRDT)
  is intentionally out of scope; sharing is permission-based, edits are
  last-write-wins.
- **Comments, version history, and presence** are not implemented.
- Sessions are in-memory, so logging in again is required after a server
  restart (documents and accounts persist; sessions do not).
- The Markdown converter is a small subset, not a full CommonMark parser.
- Next steps: persistent sessions, document version history, comments,
  real-time co-editing via WebSockets + CRDT, and a full Markdown parser.
