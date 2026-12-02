'use strict';

const errorBox = document.getElementById('error');
function showError(msg) {
  errorBox.textContent = msg || '';
  errorBox.classList.toggle('show', Boolean(msg));
  if (msg) setTimeout(() => showError(''), 6000);
}

async function api(path, options) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let me = null;

async function init() {
  try {
    const data = await api('/api/me');
    me = data.user;
    document.getElementById('who').textContent = `${me.name} (${me.email})`;
  } catch {
    window.location.href = 'login.html';
    return;
  }
  await loadDocuments();
}

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts.replace(' ', 'T') + 'Z');
  return isNaN(d) ? ts : d.toLocaleString();
}

function docRow(doc, isMine) {
  const row = document.createElement('div');
  row.className = 'doc-row';

  const title = document.createElement('span');
  title.className = 'doc-title';
  title.textContent = doc.title;
  title.title = 'Open document';
  title.addEventListener('click', () => {
    window.location.href = `editor.html?id=${doc.id}`;
  });
  row.appendChild(title);

  const badge = document.createElement('span');
  badge.className = 'badge' + (doc.role === 'viewer' ? ' viewer' : '');
  badge.textContent = doc.role;
  row.appendChild(badge);

  const meta = document.createElement('span');
  meta.className = 'meta';
  meta.textContent = isMine
    ? `Edited ${fmtTime(doc.updatedAt)}`
    : `Owned by ${doc.ownerName || doc.ownerEmail} · Edited ${fmtTime(doc.updatedAt)}`;
  row.appendChild(meta);

  const actions = document.createElement('span');
  actions.className = 'row-actions';

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = 'Open';
  openBtn.addEventListener('click', () => {
    window.location.href = `editor.html?id=${doc.id}`;
  });
  actions.appendChild(openBtn);

  if (isMine) {
    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', async () => {
      const next = window.prompt('New title:', doc.title);
      if (next === null) return;
      try {
        await api(`/api/documents/${doc.id}`, {
          method: 'PUT',
          body: JSON.stringify({ title: next }),
        });
        await loadDocuments();
      } catch (err) {
        showError(err.message);
      }
    });
    actions.appendChild(renameBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      if (!window.confirm(`Delete "${doc.title}" permanently?`)) return;
      try {
        await api(`/api/documents/${doc.id}`, { method: 'DELETE' });
        await loadDocuments();
      } catch (err) {
        showError(err.message);
      }
    });
    actions.appendChild(delBtn);
  }

  row.appendChild(actions);
  return row;
}

async function loadDocuments() {
  const { mine, shared } = await api('/api/documents');
  const mineList = document.getElementById('mine-list');
  const sharedList = document.getElementById('shared-list');
  mineList.innerHTML = '';
  sharedList.innerHTML = '';

  if (!mine.length) {
    mineList.innerHTML = '<div class="empty">No documents yet. Create one above.</div>';
  } else {
    mine.forEach((d) => mineList.appendChild(docRow(d, true)));
  }
  if (!shared.length) {
    sharedList.innerHTML = '<div class="empty">Nothing has been shared with you yet.</div>';
  } else {
    shared.forEach((d) => sharedList.appendChild(docRow(d, false)));
  }
}

document.getElementById('new-doc-btn').addEventListener('click', async () => {
  try {
    const { document: doc } = await api('/api/documents', {
      method: 'POST',
      body: JSON.stringify({ title: '' }),
    });
    window.location.href = `editor.html?id=${doc.id}`;
  } catch (err) {
    showError(err.message);
  }
});

document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!/\.(txt|md|markdown)$/i.test(file.name)) {
    showError(`"${file.name}" is not supported. Supported types: .txt and .md`);
    return;
  }
  try {
    const text = await file.text();
    const { document: doc } = await api('/api/documents/import', {
      method: 'POST',
      body: JSON.stringify({ filename: file.name, text }),
    });
    window.location.href = `editor.html?id=${doc.id}`;
  } catch (err) {
    showError(err.message);
  }
});

document.getElementById('logout-btn').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = 'login.html';
});

init();
