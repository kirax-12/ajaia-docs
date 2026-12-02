# Deploy Notes — Ajaia Docs (Vercel + Turso variant)

This folder (`app2/`) is the Vercel-deployable variant of Ajaia Docs. It is the
same application as the local Express + SQLite version, with storage moved to
`@libsql/client` so it can run against a Turso (libSQL) cloud database in
production and a plain local file database in development — no code changes
between the two.

## Environment variables (Vercel project settings)

| Variable            | Value                                             |
| ------------------- | ------------------------------------------------- |
| `TURSO_DATABASE_URL` | `libsql://<your-db>-<your-org>.turso.io`         |
| `TURSO_AUTH_TOKEN`   | The database auth token from the Turso dashboard |

With both set, the app uses the Turso cloud database. Tables (`users`,
`documents`, `shares`) are created with `CREATE TABLE IF NOT EXISTS` and the
demo users are seeded automatically on cold start.

## Vercel settings

- **Root Directory:** this folder (`app2/`) — the directory containing
  `server.js`, `api/index.js`, and `vercel.json`.
- Framework preset: Other (no build step). `vercel.json` rewrites every
  request to `api/index.js`, which exports the Express app from `server.js`.
- Static files in `public/` are served by `express.static`, as locally.

## Local run (unchanged, zero config)

```bash
npm install
npm start        # http://localhost:3000
npm test
```

With no environment variables set, the database URL defaults to
`file:data/app.db`, i.e. a local SQLite file in `data/` — identical behavior
to the original local version.

Seeded accounts: `demo@ajaia.test` / `demo1234`, `rani@ajaia.test` /
`rani1234`, `bimo@ajaia.test` / `bimo1234`.
