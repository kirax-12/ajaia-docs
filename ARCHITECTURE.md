# Architecture — Ajaia Docs

## Overview

A single Express service serves both the JSON API and the static frontend.
There is no build step and no separate frontend server. All state lives in
one SQLite file.

```
Browser (vanilla JS pages)
  │  fetch() JSON + session cookie (sid)
  ▼
Express app (app/server.js)
  ├── /public ............ static pages: login, dashboard, editor
  ├── /api/auth .......... register / login / logout / me
  ├── /api/documents ..... CRUD + import (permission-checked)
  ├── /api/documents/:id/share ... sharing (owner only)
  └── loadDoc middleware . resolves the caller's role for a document
  │
  ▼
node:sqlite (DatabaseSync) ──► app/data/app.db
  users · documents · shares
```

## Data model

**users**
| column | type | notes |
|---|---|---|
| id | INTEGER PK | autoincrement |
| email | TEXT UNIQUE | normalized to lowercase |
| name | TEXT | display name |
| password_hash | TEXT | `salt:hash` from `crypto.scrypt` |

**documents**
| column | type | notes |
|---|---|---|
| id | INTEGER PK | |
| owner_id | INTEGER FK → users | |
| title | TEXT | empty input defaults to "Untitled document" |
| content | TEXT | the document body as HTML |
| created_at / updated_at | TEXT | SQLite `datetime('now')` |

**shares**
| column | type | notes |
|---|---|---|
| document_id | INTEGER FK → documents | part of composite PK |
| user_id | INTEGER FK → users | part of composite PK |
| role | TEXT | `editor` or `viewer` (CHECK constraint) |

A user's effective role for a document is derived, never stored on the
document itself: owner if `documents.owner_id = user`, otherwise the
`shares.role` if a share row exists, otherwise no access.

## Request flow (opening a document)

1. `GET /api/documents/:id` hits `requireAuth` (session cookie → user).
2. `loadDoc` middleware loads the document and computes the caller's role
   via `getAccess(userId, docId)`: missing document → **404**, no role →
   **403**, otherwise the handler runs with `req.doc` / `req.role`.
3. The editor page uses the returned role to configure the UI (viewers get
   `contenteditable=false` and no toolbar) — but that is only presentation.
   Writes are re-checked on the server: `PUT` from a viewer → **403**,
   rename/delete/share from a non-owner → **403**.

Permission matrix enforced by the API:

| Action | Owner | Editor | Viewer | No share |
|---|---|---|---|---|
| Open / read | ✓ | ✓ | ✓ | 403 |
| Edit content | ✓ | ✓ | 403 | 403 |
| Rename | ✓ | 403 | 403 | 403 |
| Delete | ✓ | 403 | 403 | 403 |
| Share / revoke | ✓ | 403 | 403 | 403 |
| Import into doc | ✓ | ✓ | 403 | 403 |

## Key decisions and tradeoffs

- **Single-service Express + SQLite.** One process, one file for data, zero
  infrastructure. For an assessment-scale product this maximizes what can be
  verified end to end (including a restart-persistence test) and keeps
  deployment trivial: `npm install && npm start`.
- **`node:sqlite` instead of `better-sqlite3`.** `better-sqlite3` was the
  first choice, but its native node-gyp build fails on this machine's
  Node 24 toolchain. Rather than fight the build, the app uses Node's
  built-in `node:sqlite` (`DatabaseSync`), which offers the same synchronous
  prepared-statement style. The data-access code is confined to `server.js`,
  so swapping drivers later is a small, localized change. No hand-rolled
  JSON store was needed.
- **`contenteditable` + `execCommand` over a framework editor.** A heavy
  editor library (Quill/TipTap) would add a bundler and a document model to
  translate to/from. Storing the page's HTML directly keeps the model
  dead simple — what you see is literally what is stored — and the required
  formatting set (bold/italic/underline, H1–H3, lists) maps 1:1 to
  `execCommand`. Cost: `execCommand` is deprecated (though universally
  supported) and raw HTML needs care if untrusted markup is ever introduced;
  here all content originates from the app's own editor or the escaping
  Markdown/txt converter.
- **Session auth with an in-memory store.** Random 256-bit session ids in
  an `httpOnly` cookie; the map lives in process memory. Simple and
  sufficient for a single-process app; the tradeoff (sessions lost on
  restart) is documented in the README.
- **Server-side permission enforcement on every document route.** The UI
  hides controls a role cannot use, but no security decision depends on
  the UI — `loadDoc` + role checks gate every read and write.

## Prioritized / deprioritized

**Prioritized:** a correct, test-covered permission model; the full
create → edit → autosave → reopen loop with formatting intact; sharing and
revocation; import; clear JSON errors with sensible status codes.

**Deprioritized (deliberately):** real-time collaboration (would need
WebSockets + OT/CRDT and would dominate the budget), comments, version
history, presence, and a full CommonMark parser. These are listed as next
steps in the README.
