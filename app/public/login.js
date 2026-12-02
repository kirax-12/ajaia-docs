'use strict';

const errorBox = document.getElementById('error');
function showError(msg) {
  errorBox.textContent = msg || '';
  errorBox.classList.toggle('show', Boolean(msg));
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

// If already signed in, go straight to the dashboard.
api('/api/me')
  .then(() => { window.location.href = 'index.html'; })
  .catch(() => { /* stay on the login page */ });

const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const loginForm = document.getElementById('login-form');
const registerForm = document.getElementById('register-form');

function showTab(which) {
  const login = which === 'login';
  tabLogin.classList.toggle('active', login);
  tabRegister.classList.toggle('active', !login);
  loginForm.style.display = login ? '' : 'none';
  registerForm.style.display = login ? 'none' : '';
  showError('');
}
tabLogin.addEventListener('click', () => showTab('login'));
tabRegister.addEventListener('click', () => showTab('register'));

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  try {
    await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value,
      }),
    });
    window.location.href = 'index.html';
  } catch (err) {
    showError(err.message);
  }
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError('');
  try {
    await api('/api/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('register-name').value,
        email: document.getElementById('register-email').value,
        password: document.getElementById('register-password').value,
      }),
    });
    window.location.href = 'index.html';
  } catch (err) {
    showError(err.message);
  }
});
