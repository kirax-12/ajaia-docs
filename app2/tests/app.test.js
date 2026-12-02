'use strict';
/**
 * API integration tests for Ajaia Docs.
 * Boots the real server (child process) on an ephemeral port with a
 * temporary libSQL file database (TURSO_DATABASE_URL=file:<temp path>),
 * then exercises the HTTP API end to end,
 * including a server restart to prove persistence.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_DIR = path.join(__dirname, '..');
const PORT = 18700 + Math.floor(Math.random() * 200);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ajaia-docs-test-'));
const DB_PATH = path.join(TMP, 'test.db');

let server = null;

function startServer() {
  return new Promise((resolve, reject) => {
    server = spawn(process.execPath, ['server.js'], {
      cwd: APP_DIR,
      env: { ...process.env, PORT: String(PORT), TURSO_DATABASE_URL: `file:${DB_PATH}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    const fail = (err) => { if (!settled) { settled = true; reject(err); } };
    server.on('error', fail);
    server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
    const deadline = Date.now() + 15000;
    (async () => {
      while (Date.now() < deadline) {
        try {
          await fetch(`${BASE}/api/me`);
          if (!settled) { settled = true; resolve(); }
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      fail(new Error('Server did not start in time'));
    })();
  });
}

async function stopServer() {
  if (!server) return;
  const done = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await done;
  server = null;
}

/** Minimal cookie-jar client so each persona keeps its own session. */
function makeClient() {
  const jar = new Map();
  return async function request(method, urlPath, body) {
    const headers = {};
    if (jar.size) {
      headers.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${BASE}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const pair = sc.split(';')[0];
      const i = pair.indexOf('=');
      if (i > 0) {
        const name = pair.slice(0, i).trim();
        const value = pair.slice(i + 1).trim();
        if (value) jar.set(name, value); else jar.delete(name);
      }
    }
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
}

const demo = makeClient();
const rani = makeClient();
const bimo = makeClient();

let docId = null;

before(async () => {
  await startServer();
});

after(async () => {
  await stopServer();
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('login fails with a wrong password and succeeds with the right one', async () => {
  const bad = await demo('POST', '/api/login', { email: 'demo@ajaia.test', password: 'wrong-pass' });
  assert.equal(bad.status, 401);

  const good = await demo('POST', '/api/login', { email: 'demo@ajaia.test', password: 'demo1234' });
  assert.equal(good.status, 200);
  assert.equal(good.data.user.email, 'demo@ajaia.test');
  assert.equal(good.data.user.name, 'Demo User');

  const me = await demo('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'demo@ajaia.test');
});

test('unauthenticated requests are rejected', async () => {
  const anon = makeClient();
  const res = await anon('GET', '/api/documents');
  assert.equal(res.status, 401);
});

test('create, rename and edit a document; content persists via GET', async () => {
  const created = await demo('POST', '/api/documents', { title: '' });
  assert.equal(created.status, 201);
  assert.equal(created.data.document.title, 'Untitled document');
  docId = created.data.document.id;

  const renamed = await demo('PUT', `/api/documents/${docId}`, { title: 'Launch Plan' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.data.document.title, 'Launch Plan');

  const edited = await demo('PUT', `/api/documents/${docId}`, {
    content: '<h1>Hello</h1><p>First <b>draft</b>.</p>',
  });
  assert.equal(edited.status, 200);

  const fetched = await demo('GET', `/api/documents/${docId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.document.title, 'Launch Plan');
  assert.equal(fetched.data.document.content, '<h1>Hello</h1><p>First <b>draft</b>.</p>');
  assert.equal(fetched.data.document.role, 'owner');

  const list = await demo('GET', '/api/documents');
  assert.ok(list.data.mine.some((d) => d.id === docId));
});

test('a non-shared user cannot open the document (403)', async () => {
  const login = await bimo('POST', '/api/login', { email: 'bimo@ajaia.test', password: 'bimo1234' });
  assert.equal(login.status, 200);
  const res = await bimo('GET', `/api/documents/${docId}`);
  assert.equal(res.status, 403);
});

test('sharing with a nonexistent email returns 404', async () => {
  const res = await demo('POST', `/api/documents/${docId}/share`, {
    email: 'ghost@ajaia.test',
    role: 'viewer',
  });
  assert.equal(res.status, 404);
  assert.match(res.data.error, /No user with that email/);
});

test('sharing grants access: the shared user sees and opens the document', async () => {
  const share = await demo('POST', `/api/documents/${docId}/share`, {
    email: 'rani@ajaia.test',
    role: 'editor',
  });
  assert.equal(share.status, 201);
  assert.equal(share.data.share.role, 'editor');

  const login = await rani('POST', '/api/login', { email: 'rani@ajaia.test', password: 'rani1234' });
  assert.equal(login.status, 200);

  const list = await rani('GET', '/api/documents');
  assert.equal(list.status, 200);
  const sharedDoc = list.data.shared.find((d) => d.id === docId);
  assert.ok(sharedDoc, 'shared document should appear in "Shared with me"');
  assert.equal(sharedDoc.role, 'editor');

  const opened = await rani('GET', `/api/documents/${docId}`);
  assert.equal(opened.status, 200);
  assert.equal(opened.data.document.role, 'editor');
});

test('an editor can edit content but cannot rename, delete or share', async () => {
  const edit = await rani('PUT', `/api/documents/${docId}`, {
    content: '<h1>Hello</h1><p>Edited by <b>Rani</b>.</p>',
  });
  assert.equal(edit.status, 200);

  const rename = await rani('PUT', `/api/documents/${docId}`, { title: 'Hijacked Title' });
  assert.equal(rename.status, 403);

  const del = await rani('DELETE', `/api/documents/${docId}`);
  assert.equal(del.status, 403);

  const share = await rani('POST', `/api/documents/${docId}/share`, {
    email: 'bimo@ajaia.test',
    role: 'viewer',
  });
  assert.equal(share.status, 403);

  const fetched = await demo('GET', `/api/documents/${docId}`);
  assert.equal(fetched.data.document.title, 'Launch Plan');
  assert.equal(fetched.data.document.content, '<h1>Hello</h1><p>Edited by <b>Rani</b>.</p>');
});

test('a viewer can read but cannot edit (PUT returns 403)', async () => {
  const share = await demo('POST', `/api/documents/${docId}/share`, {
    email: 'bimo@ajaia.test',
    role: 'viewer',
  });
  assert.equal(share.status, 201);

  const opened = await bimo('GET', `/api/documents/${docId}`);
  assert.equal(opened.status, 200);
  assert.equal(opened.data.document.role, 'viewer');

  const edit = await bimo('PUT', `/api/documents/${docId}`, { content: '<p>sneaky</p>' });
  assert.equal(edit.status, 403);

  const fetched = await demo('GET', `/api/documents/${docId}`);
  assert.notEqual(fetched.data.document.content, '<p>sneaky</p>');
});

test('the owner can revoke access', async () => {
  const opened = await demo('GET', `/api/documents/${docId}`);
  const bimoShare = opened.data.document.shares.find((s) => s.email === 'bimo@ajaia.test');
  assert.ok(bimoShare);
  const revoke = await demo('DELETE', `/api/documents/${docId}/share/${bimoShare.userId}`);
  assert.equal(revoke.status, 200);
  const after1 = await bimo('GET', `/api/documents/${docId}`);
  assert.equal(after1.status, 403);
});

test('import creates a document from markdown with converted headings and lists', async () => {
  const md = '# Shopping List\n\n- Milk\n- Eggs\n\n## Notes\n\nBuy on Friday.';
  const res = await demo('POST', '/api/documents/import', { filename: 'list.md', text: md });
  assert.equal(res.status, 201);
  assert.equal(res.data.document.title, 'list');
  const fetched = await demo('GET', `/api/documents/${res.data.document.id}`);
  assert.match(fetched.data.document.content, /<h1>Shopping List<\/h1>/);
  assert.match(fetched.data.document.content, /<li>Milk<\/li>/);
  assert.match(fetched.data.document.content, /<h2>Notes<\/h2>/);

  const bad = await demo('POST', '/api/documents/import', { filename: 'evil.exe', text: 'x' });
  assert.equal(bad.status, 400);
});

test('registration validates input and creates a working account', async () => {
  const dewi = makeClient();
  const weak = await dewi('POST', '/api/register', {
    name: 'Dewi', email: 'dewi@ajaia.test', password: 'short',
  });
  assert.equal(weak.status, 400);

  const ok = await dewi('POST', '/api/register', {
    name: 'Dewi', email: 'dewi@ajaia.test', password: 'dewi1234',
  });
  assert.equal(ok.status, 201);

  const dup = await dewi('POST', '/api/register', {
    name: 'Dewi Lagi', email: 'dewi@ajaia.test', password: 'dewi1234',
  });
  assert.equal(dup.status, 409);

  // The new account has no access to the demo document.
  const noAccess = await dewi('GET', `/api/documents/${docId}`);
  assert.equal(noAccess.status, 403);
});

test('documents survive a server restart (SQLite persistence)', async () => {
  await stopServer();
  await startServer();
  const fresh = makeClient();
  const login = await fresh('POST', '/api/login', { email: 'demo@ajaia.test', password: 'demo1234' });
  assert.equal(login.status, 200);
  const fetched = await fresh('GET', `/api/documents/${docId}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.data.document.title, 'Launch Plan');
  assert.equal(fetched.data.document.content, '<h1>Hello</h1><p>Edited by <b>Rani</b>.</p>');
});
