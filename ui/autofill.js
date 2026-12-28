'use strict';

// The list under a focused form field: saved addresses, or logins and the box for Apple's code
// (showAutofill and showSignIn in main.js).
const box = document.getElementById('box');

// macOS shows six digits; they go to Apple's helper and nowhere else.
function askCode({ message }) {
  const form = document.createElement('form');
  form.className = 'code';
  form.innerHTML = '<label for="digits">Type the 6 digits your Mac shows</label><input id="digits" inputmode="numeric" maxlength="6" autocomplete="off" spellcheck="false"><p role="status"></p><button type="button">Cancel</button>'; // fixed markup
  const input = form.querySelector('input');
  form.querySelector('p').textContent = message;
  form.querySelector('button').addEventListener('click', () => browserAPI.cancelAutofill());
  form.addEventListener('keydown', (e) => e.key === 'Escape' && browserAPI.cancelAutofill());
  form.addEventListener('submit', (e) => e.preventDefault());
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '');
    if (input.value.length < 6) return;
    input.disabled = true;
    browserAPI.autofillCode(input.value);
  });
  box.append(form);
  input.focus();
}

browserAPI.onAutofillList(({ items, code, manage: showManage }) => {
  box.textContent = '';
  if (code) return askCode(code);
  for (const item of items) {
    const row = document.createElement('button');
    row.className = 'row';
    row.setAttribute('role', 'option');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.label;
    const detail = document.createElement('span');
    detail.className = 'detail';
    detail.textContent = item.detail || '';
    if (item.key) {
      row.classList.add('key');
      row.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.500" cy="8" r="2.750"/><path d="M8.250 8h5.500v2.250M11.250 8v1.750"/></svg>'; // fixed markup
      row.append(name);
    } else row.append(name, detail);
    row.addEventListener('mousedown', (e) => e.preventDefault());
    row.addEventListener('click', () => browserAPI.chooseAutofill(item.id));
    box.append(row);
  }
  if (showManage === false) return;
  const manage = document.createElement('button');
  manage.className = 'manage';
  manage.textContent = 'Manage addresses…';
  manage.addEventListener('click', () => browserAPI.manageAutofill());
  box.append(manage);
});
