# AI Workflow — how this was built

This project was built with an AI coding assistant (Claude, via Muse)
acting as a pair engineer: the human set the requirements, constraints, and
acceptance criteria; the assistant proposed the implementation plan, wrote
the code, and ran the verification loop. AI use was intentional and
visible, per the assessment's "be intentionally AI" guideline.

## Where AI sped the work up

- **Scaffolding** — the Express service layout, route skeleton, schema DDL,
  and the three static pages (login, dashboard, editor) were generated from
  the requirements in one pass, then reviewed and adjusted.
- **Permission matrix** — the owner/editor/viewer capability table was
  written out first and turned directly into the `loadDoc` middleware and
  per-route role checks, plus matching test cases for each cell that must
  return 403.
- **Markdown converter** — the small hand-rolled `.md` → HTML converter
  (headings, lists, paragraphs, with HTML escaping) was drafted by the
  assistant and verified by an integration test.
- **Tests** — the `node:test` suite structure (boot the real server as a
  child process on an ephemeral port with a temp DB, cookie-jar clients per
  persona, restart-persistence test) came from the assistant and caught
  real issues during development.

## What was changed or rejected

- **Heavy editor library — rejected.** The first plan considered a rich
  editor package (Quill-class). It was dropped in favor of dependency-free
  `contenteditable` + `execCommand`: no bundler, no document-model
  translation, stored HTML is exactly what the user sees. Simpler to
  deploy and to verify within the time limit.
- **`better-sqlite3` — attempted, then replaced.** Its native build failed
  on this machine (node-gyp, Node 24). Instead of burning time on the
  toolchain, the storage layer switched to Node's built-in `node:sqlite`,
  which has the same synchronous API shape. The fallback is documented in
  `ARCHITECTURE.md`.
- **First-pass auth — simplified.** An early sketch had token/JWT plumbing;
  it was replaced with seeded users + registration and a plain session
  cookie with an in-memory store, which is all a single-process app needs.
- **`node --test tests/` quirk — worked around.** On this Node version the
  directory argument is resolved as a module path, so a tiny
  `tests/index.js` entry file was added so the required `npm test` script
  runs the suite unchanged.

## How it was verified

- **Automated API tests** (`npm test`, 12 tests): login success/failure,
  unauthenticated rejection, create + rename + content persistence,
  sharing grants access, editor limits (no rename/delete/share), viewer
  read-only (PUT → 403), non-shared user → 403, share with unknown email →
  404, revocation, Markdown import, registration validation, and a
  server-restart persistence test.
- **Manual smoke test** with `curl` against a fresh boot on port 3000:
  login cookie flow, create → share → viewer edit attempt → shared list.
- **Manual flow checklist** in the browser: register, create, format with
  every toolbar button, autosave indicator, reopen (formatting intact),
  share as editor and as viewer, revoke, import `.txt` and `.md` from both
  the dashboard and the editor, and error states for unsupported types.
