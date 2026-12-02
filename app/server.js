'use strict';
/**
 * Ajaia Docs — small collaborative document editor.
 * Single-service Express app + SQLite (node:sqlite) + vanilla JS frontend.
 *
 * Storage note: better-sqlite3 failed to build natively on this machine
 * (node-gyp / Node 24), so the built-in node:sqlite DatabaseSync is used
 * behind this module — same synchronous API shape, zero native deps.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'app.db');

/* ------------------------------------------------------------------ DB */
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS shares (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('editor','viewer')),
    PRIMARY KEY (document_id, user_id)
  );
`);

/* ------------------------------------------------------- password utils */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

/* ----------------------------------------------------------------- seed */
const SEED_USERS = [
  { email: 'demo@ajaia.test', name: 'Demo User', password: 'demo1234' },
  { email: 'rani@ajaia.test', name: 'Rani', password: 'rani1234' },
  { email: 'bimo@ajaia.test', name: 'Bimo', password: 'bimo1234' },
];
const insertUser = db.prepare('INSERT OR IGNORE INTO users (email, name, password_hash) VALUES (?, ?, ?)');
for (const u of SEED_USERS) insertUser.run(u.email, u.name, hashPassword(u.password));

/* -------------------------------------------------------------- sessions */
const sessions = new Map(); // sid -> userId
function createSession(userId) {
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, userId);
  return sid;
}
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const sid = parseCookies(req).sid;
  if (!sid) return null;
  const userId = sessions.get(sid);
  if (!userId) return null;
  return db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(userId) || null;
}
function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  req.user = user;
  next();
}

/* -------------------------------------------------------- markdown/text */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Very small Markdown subset: #/##/### headings, - or * bullets, 1. numbered, paragraphs. */
function markdownToHtml(md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let listType = null; // 'ul' | 'ol'
  const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      closeList();
      out.push(`<h${heading[1].length}>${escapeHtml(heading[2])}</h${heading[1].length}>`);
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol';
      if (listType !== type) { closeList(); out.push(`<${type}>`); listType = type; }
      out.push(`<li>${escapeHtml((bullet || numbered)[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${escapeHtml(line)}</p>`);
  }
  closeList();
  return out.join('\n');
}

function textToHtml(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

function convertUpload(filename, text) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return markdownToHtml(text);
  if (lower.endsWith('.txt')) return textToHtml(text);
  return null; // unsupported
}

/* ------------------------------------------------------------ permissions */
/** Returns { doc, role } where role is 'owner' | 'editor' | 'viewer', or { doc: null } if the doc does not exist, or { doc, role: null } if no access. */
function getAccess(userId, docId) {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
  if (!doc) return { doc: null, role: null };
  if (doc.owner_id === userId) return { doc, role: 'owner' };
  const share = db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?').get(docId, userId);
  return { doc, role: share ? share.role : null };
}
function loadDoc(req, res, next) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: 'Document not found' });
  const { doc, role } = getAccess(req.user.id, id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  if (!role) return res.status(403).json({ error: 'You do not have access to this document' });
  req.doc = doc;
  req.role = role;
  next();
}

/* ------------------------------------------------------------------- app */
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

/* -------------------------------------------------------------- auth API */
app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
    return res.status(400).json({ error: 'A valid email is required' });
  }
  if (!password || String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) return res.status(409).json({ error: 'An account with this email already exists' });
  const info = db
    .prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
    .run(normalizedEmail, String(name).trim(), hashPassword(String(password)));
  const user = { id: Number(info.lastInsertRowid), email: normalizedEmail, name: String(name).trim() };
  const sid = createSession(user.id);
  res.cookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/' });
  return res.status(201).json({ user });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required' });
  const row = db
    .prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?')
    .get(String(email).trim().toLowerCase());
  if (!row || !verifyPassword(String(password), row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const sid = createSession(row.id);
  res.cookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/' });
  return res.json({ user: { id: row.id, email: row.email, name: row.name } });
});

app.post('/api/logout', (req, res) => {
  const sid = parseCookies(req).sid;
  if (sid) sessions.delete(sid);
  res.clearCookie('sid', { path: '/' });
  return res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: req.user }));

/* ---------------------------------------------------------- documents API */
function docSummary(row, role, owner) {
  return {
    id: row.id,
    title: row.title,
    role,
    ownerEmail: owner ? owner.email : undefined,
    ownerName: owner ? owner.name : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

app.get('/api/documents', requireAuth, (req, res) => {
  const mine = db
    .prepare('SELECT * FROM documents WHERE owner_id = ? ORDER BY updated_at DESC')
    .all(req.user.id)
    .map((d) => docSummary(d, 'owner', req.user));
  const sharedRows = db
    .prepare(
      `SELECT d.*, s.role AS share_role, u.email AS owner_email, u.name AS owner_name
       FROM shares s
       JOIN documents d ON d.id = s.document_id
       JOIN users u ON u.id = d.owner_id
       WHERE s.user_id = ?
       ORDER BY d.updated_at DESC`
    )
    .all(req.user.id);
  const shared = sharedRows.map((d) =>
    docSummary(d, d.share_role, { email: d.owner_email, name: d.owner_name })
  );
  return res.json({ mine, shared });
});

app.post('/api/documents', requireAuth, (req, res) => {
  const title = (req.body && String(req.body.title || '').trim()) || 'Untitled document';
  const content = req.body && typeof req.body.content === 'string' ? req.body.content : '';
  const info = db
    .prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)')
    .run(req.user.id, title, content);
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(info.lastInsertRowid));
  return res.status(201).json({ document: docSummary(doc, 'owner', req.user) });
});

app.get('/api/documents/:id', requireAuth, loadDoc, (req, res) => {
  const payload = {
    id: req.doc.id,
    title: req.doc.title,
    content: req.doc.content,
    role: req.role,
    ownerId: req.doc.owner_id,
    createdAt: req.doc.created_at,
    updatedAt: req.doc.updated_at,
  };
  if (req.role === 'owner') {
    payload.shares = db
      .prepare(
        `SELECT s.user_id AS userId, s.role, u.email, u.name
         FROM shares s JOIN users u ON u.id = s.user_id
         WHERE s.document_id = ? ORDER BY u.email`
      )
      .all(req.doc.id);
  }
  return res.json({ document: payload });
});

app.put('/api/documents/:id', requireAuth, loadDoc, (req, res) => {
  if (req.role === 'viewer') {
    return res.status(403).json({ error: 'Viewers cannot edit this document' });
  }
  const { title, content } = req.body || {};
  let newTitle = req.doc.title;
  if (title !== undefined) {
    const t = String(title).trim() || 'Untitled document';
    if (t !== req.doc.title && req.role !== 'owner') {
      return res.status(403).json({ error: 'Only the owner can rename this document' });
    }
    newTitle = t;
  }
  const newContent = typeof content === 'string' ? content : req.doc.content;
  db.prepare("UPDATE documents SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?")
    .run(newTitle, newContent, req.doc.id);
  const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.doc.id);
  return res.json({
    document: { id: updated.id, title: updated.title, content: updated.content, updatedAt: updated.updated_at },
  });
});

app.delete('/api/documents/:id', requireAuth, loadDoc, (req, res) => {
  if (req.role !== 'owner') {
    return res.status(403).json({ error: 'Only the owner can delete this document' });
  }
  db.prepare('DELETE FROM shares WHERE document_id = ?').run(req.doc.id);
  db.prepare('DELETE FROM documents WHERE id = ?').run(req.doc.id);
  return res.json({ ok: true });
});

/* -------------------------------------------------------------- sharing */
app.post('/api/documents/:id/share', requireAuth, loadDoc, (req, res) => {
  if (req.role !== 'owner') {
    return res.status(403).json({ error: 'Only the owner can share this document' });
  }
  const { email, role } = req.body || {};
  if (!email) return res.status(400).json({ error: 'Email is required' });
  if (!['editor', 'viewer'].includes(role)) {
    return res.status(400).json({ error: "Role must be 'editor' or 'viewer'" });
  }
  const target = db
    .prepare('SELECT id, email, name FROM users WHERE email = ?')
    .get(String(email).trim().toLowerCase());
  if (!target) return res.status(404).json({ error: 'No user with that email' });
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot share a document with yourself' });
  }
  db.prepare(
    `INSERT INTO shares (document_id, user_id, role) VALUES (?, ?, ?)
     ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role`
  ).run(req.doc.id, target.id, role);
  return res.status(201).json({ share: { userId: target.id, email: target.email, name: target.name, role } });
});

app.delete('/api/documents/:id/share/:userId', requireAuth, loadDoc, (req, res) => {
  if (req.role !== 'owner') {
    return res.status(403).json({ error: 'Only the owner can manage sharing' });
  }
  const userId = Number(req.params.userId);
  db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?').run(req.doc.id, userId);
  return res.json({ ok: true });
});

/* --------------------------------------------------------------- import */
app.post('/api/documents/import', requireAuth, (req, res) => {
  const { filename, text } = req.body || {};
  if (!filename || typeof text !== 'string') {
    return res.status(400).json({ error: 'filename and text are required' });
  }
  const html = convertUpload(filename, text);
  if (html === null) {
    return res.status(400).json({ error: 'Unsupported file type. Supported types: .txt and .md' });
  }
  const title = String(filename).replace(/\.(txt|md|markdown)$/i, '') || 'Untitled document';
  const info = db
    .prepare('INSERT INTO documents (owner_id, title, content) VALUES (?, ?, ?)')
    .run(req.user.id, title, html);
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(info.lastInsertRowid));
  return res.status(201).json({ document: docSummary(doc, 'owner', req.user) });
});

app.post('/api/documents/:id/import', requireAuth, loadDoc, (req, res) => {
  if (req.role === 'viewer') {
    return res.status(403).json({ error: 'Viewers cannot edit this document' });
  }
  const { filename, text } = req.body || {};
  if (!filename || typeof text !== 'string') {
    return res.status(400).json({ error: 'filename and text are required' });
  }
  const html = convertUpload(filename, text);
  if (html === null) {
    return res.status(400).json({ error: 'Unsupported file type. Supported types: .txt and .md' });
  }
  const newContent = req.doc.content ? `${req.doc.content}\n${html}` : html;
  db.prepare("UPDATE documents SET content = ?, updated_at = datetime('now') WHERE id = ?")
    .run(newContent, req.doc.id);
  return res.json({ ok: true, content: newContent });
});

/* -------------------------------------------------------------- fallback */
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Ajaia Docs listening on http://localhost:${PORT} (db: ${DB_PATH})`);
  });
}

module.exports = { app, markdownToHtml, textToHtml };
