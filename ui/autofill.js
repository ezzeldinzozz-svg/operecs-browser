'use strict';

// The list of saved addresses shown under a focused form field (see showAutofill in main.js).
const box = document.getElementById('box');

browserAPI.onAutofillList(({ items, manage: showManage }) => {
  box.textContent = '';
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
