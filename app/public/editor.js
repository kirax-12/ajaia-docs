'use strict';

const params = new URLSearchParams(window.location.search);
const docId = params.get('id');

const errorBox = document.getElementById('error');
function showError(msg, box) {
  const target = box || errorBox;
  target.textContent = msg || '';
  target.classList.toggle('show', Boolean(msg));
  if (msg && !box) setTimeout(() => showError(''), 6000);
}

async function api(path, options) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const page = document.getElementById('page');
const titleInput = document.getElementById('doc-title');
const saveState = document.getElementById('save-state');
const toolbar = document.getElementById('toolbar');

let doc = null;
let saveTimer = null;
let saving = false;
let dirtyWhileSaving = false;

function setSaveState(text) {
  saveState.textContent = text;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour12: false });
}

async function save() {
  if (!doc || doc.role === 'viewer') return;
  if (saving) { dirtyWhileSaving = true; return; }
  saving = true;
  setSaveState('Saving…');
  try {
    const body = { content: page.innerHTML };
    if (doc.role === 'owner') body.title = titleInput.value;
    const { document: updated } = await api(`/api/documents/${docId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    doc.title = updated.title;
    doc.content = updated.content;
    setSaveState(`Saved ${nowTime()}`);
  } catch (err) {
    setSaveState('Save failed');
    showError(err.message);
  } finally {
    saving = false;
    if (dirtyWhileSaving) {
      dirtyWhileSaving = false;
      scheduleSave();
    }
  }
}

function scheduleSave() {
  setSaveState('Unsaved changes');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 800);
}

function applyRole() {
  const role = doc.role;
  document.getElementById('role-badge').textContent = role;
  document.getElementById('role-badge').className =
    'badge' + (role === 'viewer' ? ' viewer' : '');

  if (role === 'viewer') {
    page.contentEditable = 'false';
    toolbar.style.display = 'none';
    titleInput.disabled = true;
    document.getElementById('import-wrap').style.display = 'none';
    setSaveState('View only');
  } else {
    page.contentEditable = 'true';
    // Editors may edit content but not rename — the title field is owner-only.
    titleInput.disabled = role !== 'owner';
  }
  if (role === 'owner') {
    document.getElementById('share-btn').style.display = '';
  }
}

function renderShares(shares) {
  const list = document.getElementById('share-list');
  list.innerHTML = '';
  if (!shares || !shares.length) {
    list.innerHTML = '<div class="hint">Not shared with anyone yet.</div>';
    return;
  }
  for (const s of shares) {
    const item = document.createElement('div');
    item.className = 'share-item';
    const label = document.createElement('span');
    label.className = 'grow';
    label.textContent = `${s.name} (${s.email}) — ${s.role}`;
    const revoke = document.createElement('button');
    revoke.type = 'button';
    revoke.className = 'danger';
    revoke.textContent = 'Revoke';
    revoke.addEventListener('click', async () => {
      try {
        await api(`/api/documents/${docId}/share/${s.userId}`, { method: 'DELETE' });
        await refreshShares();
      } catch (err) {
        showError(err.message, document.getElementById('share-error'));
      }
    });
    item.appendChild(label);
    item.appendChild(revoke);
    list.appendChild(item);
  }
}

async function refreshShares() {
  const { document: fresh } = await api(`/api/documents/${docId}`);
  renderShares(fresh.shares);
}

async function init() {
  if (!docId) {
    window.location.href = 'index.html';
    return;
  }
  let me;
  try {
    const data = await api('/api/me');
    me = data.user;
    document.getElementById('who').textContent = `${me.name} (${me.email})`;
  } catch {
    window.location.href = 'login.html';
    return;
  }
  try {
    const { document: loaded } = await api(`/api/documents/${docId}`);
    doc = loaded;
  } catch (err) {
    document.querySelector('.page-wrap').innerHTML =
      `<div style="max-width:600px;text-align:center">
         <h2>${err.status === 403 ? 'No access' : 'Document not found'}</h2>
         <p class="hint">${err.message}</p>
         <p><a href="index.html">← Back to my documents</a></p>
       </div>`;
    toolbar.style.display = 'none';
    return;
  }
  document.title = `${doc.title} — Ajaia Docs`;
  titleInput.value = doc.title;
  page.innerHTML = doc.content || '';
  applyRole();
  if (doc.role === 'owner') renderShares(doc.shares);
  if (doc.role !== 'viewer') setSaveState(`Saved ${nowTime()}`);
}

/* ------------------------------------------------------------- toolbar */
toolbar.addEventListener('mousedown', (e) => {
  // Keep the editor selection alive when clicking toolbar buttons.
  if (e.target.closest('button')) e.preventDefault();
});
toolbar.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  page.focus();
  if (btn.dataset.cmd) {
    document.execCommand(btn.dataset.cmd, false, null);
  } else if (btn.dataset.block) {
    document.execCommand('formatBlock', false, btn.dataset.block);
  }
  scheduleSave();
});

/* ------------------------------------------------------------ autosave */
page.addEventListener('input', scheduleSave);
titleInput.addEventListener('input', () => {
  if (doc && doc.role === 'owner') scheduleSave();
});
titleInput.addEventListener('blur', () => {
  if (doc && doc.role === 'owner') save();
});

/* --------------------------------------------------------------- share */
const shareModal = document.getElementById('share-modal');
document.getElementById('share-btn').addEventListener('click', () => {
  showError('', document.getElementById('share-error'));
  shareModal.classList.add('show');
});
document.getElementById('share-close').addEventListener('click', () => {
  shareModal.classList.remove('show');
});
shareModal.addEventListener('click', (e) => {
  if (e.target === shareModal) shareModal.classList.remove('show');
});
document.getElementById('share-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const shareError = document.getElementById('share-error');
  showError('', shareError);
  try {
    await api(`/api/documents/${docId}/share`, {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('share-email').value,
        role: document.getElementById('share-role').value,
      }),
    });
    document.getElementById('share-email').value = '';
    await refreshShares();
  } catch (err) {
    showError(err.message, shareError);
  }
});

/* -------------------------------------------------------------- import */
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
    const { content } = await api(`/api/documents/${docId}/import`, {
      method: 'POST',
      body: JSON.stringify({ filename: file.name, text }),
    });
    page.innerHTML = content;
    setSaveState(`Saved ${nowTime()}`);
  } catch (err) {
    showError(err.message);
  }
});

/* -------------------------------------------------------------- logout */
document.getElementById('logout-btn').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  window.location.href = 'login.html';
});

init();
