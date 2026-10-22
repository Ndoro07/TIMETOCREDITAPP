const form = document.querySelector('#login-form');
const error = document.querySelector('#error');
const submit = document.querySelector('#submit');
let csrfToken;
async function initialize() {
  const response = await fetch('/api/session');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  if (data.user) { window.location.assign(data.user.dashboard); return; }
  csrfToken = data.csrfToken;
  submit.disabled = false;
}
initialize().catch(() => { error.textContent = 'Unable to start a secure session. Reload this page to try again.'; });
document.querySelector('#toggle-password').addEventListener('click', (event) => {
  const input = form.elements.password;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  event.target.textContent = show ? 'Hide password' : 'Show password';
  event.target.setAttribute('aria-pressed', String(show));
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  if (!form.elements.username.value.trim()) { error.textContent = 'Enter your username.'; return; }
  submit.disabled = true;
  error.textContent = '';
  try {
    const response = await fetch('/login', { method: 'POST', headers: {
      'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
    }, body: JSON.stringify({ username: form.elements.username.value, password: form.elements.password.value }) });
    const data = await response.json();
    if (!response.ok) { error.textContent = data.error; return; }
    window.location.assign(data.redirect);
  } catch { error.textContent = 'Unable to connect. Please try again.'; }
  finally { submit.disabled = false; }
});
