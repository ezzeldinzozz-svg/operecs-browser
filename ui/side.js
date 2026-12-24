'use strict';

// The side panel's own parts (lib/side.js says what's open and where): its header with the apps,
// the handle that resizes it, the size picker, the list to add an app from, and the page check.
// The apps' pages and the notes are views of their own, placed over this by the main process.

(() => {
  const GAP = 8; // around the panel; the handle sits in the gap next to the page
  const line = (d) => icon(d);
  const GLYPHS = {
    whatsapp: ['#25d366', '<path d="m2.6 13.4.9-2.8a5.6 5.6 0 1 1 2 1.95z"/><path d="M6.1 6c.1 2.1 1.7 3.8 3.8 3.9l.6-1.1-1.3-.8-.7.5c-.6-.3-1-.7-1.3-1.3l.5-.7-.7-1.2z"/>'],
    telegram: ['#2aabee', '<path d="M13.7 3 2.3 7.4l3.4 1.35L11.2 5 7.1 9.6l4.3 3.1z"/><path d="M5.7 8.75v3.6l1.7-2.4"/>'],
    messenger: ['#0a84ff', '<path d="M8 2.4c-3.3 0-5.8 2.3-5.8 5.3 0 1.6.7 3 1.9 4v2l1.8-1c.7.2 1.4.3 2.1.3 3.3 0 5.8-2.3 5.8-5.3S11.3 2.4 8 2.4z"/><path d="m4.9 9 2.2-2.3 1.8 1.5 2.2-1.8"/>'],
    instagram: ['#e1306c', '<rect x="2.5" y="2.5" width="11" height="11" rx="3.25"/><circle cx="8" cy="8" r="2.6"/><path d="M11.2 4.8h.01"/>'],
    slack: ['#e01e5a', '<path d="M6.6 2.5 5.4 13.5M10.6 2.5 9.4 13.5M2.9 6h10.6M2.5 10h10.6"/>'],
    discord: ['#5865f2', '<path d="M5.6 4.2a10 10 0 0 1 4.8 0l.6-.9c1 .2 1.6.5 2.1.8 1 1.9 1.3 4.1 1.1 6.6-.9.8-1.9 1.3-3 1.5l-.7-1.2M5.6 4.2 5 3.3c-1 .2-1.6.5-2.1.8C1.9 6 1.6 8.2 1.8 10.7c.9.8 1.9 1.3 3 1.5l.7-1.2M4.7 10.6c2.2.9 4.4.9 6.6 0"/><path d="M6.1 7.7v.4M9.9 7.7v.4"/>'],
    gmail: ['#ea4335', '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="m2.5 4.5 5.5 4.5 5.5-4.5"/>'],
    calendar: ['#4285f4', '<rect x="2.5" y="3.25" width="11" height="10.25" rx="1.75"/><path d="M2.5 6.5h11M5.5 2v2.25M10.5 2v2.25M8 8.75V11"/>'],
    spotify: ['#1db954', '<circle cx="8" cy="8" r="5.75"/><path d="M5 6.5c2.2-.6 4.3-.4 6.1.6M5.3 8.5c1.8-.5 3.5-.3 5 .5M5.6 10.4c1.4-.3 2.7-.2 3.9.4"/>'],
    ytmusic: ['#ff3347', '<circle cx="8" cy="8" r="5.75"/><circle cx="8" cy="8" r="3.5"/><path d="m7.2 6.5 2.3 1.5-2.3 1.5z"/>'],
    chatgpt: ['currentColor', '<rect x="5.7" y="2.25" width="4.6" height="11.5" rx="2.3"/><rect x="5.7" y="2.25" width="4.6" height="11.5" rx="2.3" transform="rotate(60 8 8)"/><rect x="5.7" y="2.25" width="4.6" height="11.5" rx="2.3" transform="rotate(120 8 8)"/>'],
    claude: ['#d97757', '<path d="M8 2.25v11.5M2.25 8h11.5M3.9 3.9l8.2 8.2M12.1 3.9l-8.2 8.2"/>'],
  };
  const PLUS = line('<path d="M8 3.5v9M3.5 8h9"/>');
  const DOTS = line('<path d="M4 8h.01M8 8h.01M12 8h.01" stroke-width="2"/>');
  const SIZE = line('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M9.5 3v10"/>');
  const CLOSE = line('<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>');
  const AGAIN = line('<path d="M13 8a5 5 0 1 1-1.46-3.54L13 5.9"/><path d="M13 2.75V5.9H9.85"/>');
  const COPY = line('<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>');
  const WHERE = line('<circle cx="8" cy="8" r="3.25"/><path d="M8 1.75v2M8 12.25v2M1.75 8h2M12.25 8h2"/>');

  const panel = $('side');
  const head = $('side-head');
  const body = $('side-body');
  const grip = $('side-grip');
  const sizes = $('sidesize');
  let now = { kind: null, box: null };
  let drawn = ''; // what the body shows, so typing in it isn't lost to a redraw
  let addAs = ''; // the account a new app signs in with

  const button = (cls, svg, title, run) => {
    const b = el('button', cls);
    b.type = 'button';
    b.innerHTML = svg;
    b.title = b.ariaLabel = title;
    b.addEventListener('click', run);
    return b;
  };
  // the app's real icon, or a drawing of it until it's known
  const picture = ({ icon: src, preset, key, name }) => {
    if (src) {
      const img = el('img');
      img.src = src;
      img.alt = '';
      img.draggable = false;
      img.addEventListener('error', () => img.replaceWith(picture({ preset, key, name })));
      return img;
    }
    const glyph = GLYPHS[preset || key];
    const span = el('span', glyph ? 'glyph' : 'glyph letter', glyph ? '' : (name || '?').trim().charAt(0).toUpperCase());
    if (glyph) {
      span.innerHTML = line(glyph[1]);
      span.style.color = glyph[0];
    }
    return span;
  };

  // ---------------------------------------------------------------- the panel

  api.onSide((state) => {
    const before = now;
    now = state;
    const { kind, box } = state;
    $('apps-btn').classList.toggle('on', kind === 'apps');
    $('apps-count').textContent = state.unread ? (state.unread > 99 ? '99+' : String(state.unread)) : '';
    $('apps-btn').title = $('apps-btn').ariaLabel = `Apps in the side panel (⌥⌘A)${state.unread ? `: ${state.unread} unread` : ''}`;
    panel.hidden = !box || kind === 'notes';
    grip.hidden = !box;
    if (!box) {
      closeSizes();
      drawn = '';
      return;
    }
    for (const [k, v] of Object.entries({ left: box.x, top: box.y, width: box.width, height: box.height })) panel.style[k] = `${v}px`;
    Object.assign(grip.style, { left: `${box.left ? box.x + box.width : box.x - GAP}px`, top: `${box.y}px`, height: `${box.height}px` });
    grip.setAttribute('aria-valuenow', String(box.width));
    if (kind !== before.kind) panel.classList.add('fresh'), setTimeout(() => panel.classList.remove('fresh'), 260);
    if (kind === 'notes') return;
    drawHead();
    drawBody();
    if (!sizes.hidden) drawSizes();
  });

  function drawHead() {
    const { kind, apps, check } = now;
    const focused = head.contains(document.activeElement) ? document.activeElement.dataset.id || document.activeElement.className : null;
    head.classList.toggle('loading', kind === 'apps' ? !!apps.loading && !apps.picker : !!check && check.web && check.checking);
    const start = el('div', 'side-start');
    if (kind === 'apps') {
      start.role = 'tablist';
      start.ariaLabel = 'Apps';
      for (const a of apps.list) start.append(appButton(a, a.id === apps.active));
      const add = button('side-add', PLUS, 'Add an app', () => api.sideAppPicker(!apps.picker));
      add.classList.toggle('on', apps.picker);
      start.append(add);
    } else {
      start.append(el('span', 'side-name', 'Page check'), el('span', 'side-of', (check && check.site) || ''));
    }
    const tools = el('div', 'side-tools');
    if (kind === 'apps' && apps.active) tools.append(button('side-more', DOTS, 'App options', () => api.sideAppMenu(apps.active)));
    if (kind === 'check' && check && check.web) {
      const copy = button('side-copy', COPY, 'Copy everything as text', async () => {
        if (!(await api.copyPageCheck())) return;
        copied = Date.now();
        drawHead();
        setTimeout(drawHead, 1500);
      });
      if (Date.now() - copied < 1400) (copy.classList.add('done'), (copy.innerHTML = line('<path d="m3.500 8.500 3 3 6-7"/>')));
      tools.append(copy, button('side-again', AGAIN, 'Check again', () => api.checkPage()));
    }
    const size = button('side-size', SIZE, 'Panel size and side', () => (sizes.hidden ? openSizes() : closeSizes()));
    size.id = 'side-size';
    size.ariaHasPopup = 'dialog';
    if (now.box.left) size.classList.add('flip');
    tools.append(size, button('side-close', CLOSE, 'Close the panel', () => api.closeSide()));
    head.replaceChildren(start, tools);
    if (focused) [...head.querySelectorAll('button')].find((b) => b.dataset.id === focused || b.className === focused)?.focus({ preventScroll: true });
    start.querySelector('.side-app.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  let copied = 0;

  function appButton(a, active) {
    const b = el('button', `side-app${active ? ' on' : ''}${a.awake ? '' : ' asleep'}`);
    b.type = 'button';
    b.role = 'tab';
    b.ariaSelected = String(active);
    b.dataset.id = a.id;
    b.draggable = true;
    b.title = b.ariaLabel = [a.name + (a.account ? ` · ${a.account.name}` : ''), a.unread ? `${a.unread} unread` : '', a.muted ? 'muted' : ''].filter(Boolean).join(', ');
    b.append(picture(a));
    if (a.unread) b.append(el('span', 'side-badge', a.unread > 99 ? '99+' : String(a.unread)));
    else if (a.sound) b.append(el('span', 'side-sound'));
    if (a.account) b.append(Object.assign(el('span', 'side-account'), { style: `background: ${a.account.color}` }));
    b.addEventListener('click', () => api.openSideApp(a.id));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      api.sideAppMenu(a.id);
    });
    // drag an app along the row to put it somewhere else
    b.addEventListener('dragstart', (e) => {
      dragged = a.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-operecs-side-app', a.id);
      b.classList.add('dragging');
    });
    b.addEventListener('dragend', () => {
      dragged = null;
      b.classList.remove('dragging');
    });
    b.addEventListener('dragover', (e) => dragged && dragged !== a.id && e.preventDefault());
    b.addEventListener('drop', (e) => {
      if (!dragged || dragged === a.id) return;
      e.preventDefault();
      api.moveSideApp(dragged, now.apps.list.findIndex((x) => x.id === a.id));
    });
    return b;
  }
  let dragged = null;
  // arrows move through the apps, like tabs
  head.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const at = e.target.closest('.side-app');
    if (!step || !at) return;
    const all = [...head.querySelectorAll('.side-app')];
    all[(all.indexOf(at) + step + all.length) % all.length].focus();
    e.preventDefault();
  });

  function drawBody() {
    const { kind, apps, check } = now;
    const view = kind === 'check' ? 'check' : apps.picker ? 'picker' : apps.failed ? 'failed' : 'app';
    const key = JSON.stringify(view === 'picker' ? { view, presets: apps.presets, accounts: apps.accounts, here: apps.here, full: apps.full, some: !!apps.list.length } : view === 'check' ? { view, check } : { view, why: apps.failed, active: apps.active });
    if (key === drawn) return;
    const same = drawn.startsWith(`{"view":"${view}"`);
    drawn = key;
    const at = same ? body.scrollTop : 0;
    body.className = `side-body ${view}`;
    if (view === 'picker') drawPicker(apps);
    else if (view === 'check') drawCheck(check);
    else if (view === 'failed') {
      const app = apps.list.find((a) => a.id === apps.active) || { name: 'The app' };
      const again = el('button', 'side-do primary', 'Try again');
      again.addEventListener('click', () => api.reloadSideApp(apps.active));
      body.replaceChildren(el('h2', '', `${app.name} didn’t open`), el('p', '', apps.failed), again);
    } else body.replaceChildren();
    body.scrollTop = at;
  }

  // ---------------------------------------------------------------- adding an app

  function drawPicker({ presets, accounts, here, full, list }) {
    const typedText = body.querySelector('#side-url')?.value || '';
    const hadFocus = document.activeElement?.id === 'side-url';
    const parts = [el('h2', '', list.length ? 'Add an app' : 'Keep an app beside your page'), el('p', '', 'It stays open while you browse, and messages still arrive while the panel is closed.')];
    if (full) {
      body.replaceChildren(...parts, el('p', '', 'There’s no room for more. Remove one first.'));
      return;
    }
    if (!accounts.some((a) => a.id === addAs)) addAs = '';
    const add = (what) => api.addSideApp({ ...what, account: addAs || undefined });

    const grid = el('div', 'side-grid');
    presets.forEach((p, i) => {
      const b = el('button', 'side-pick');
      b.type = 'button';
      b.style.setProperty('--i', i);
      b.append(picture(p), el('span', 'nm', p.name));
      if (p.added) b.append(el('span', 'side-added', 'Added'));
      b.title = p.added ? `Add another ${p.name}` : `Add ${p.name}`;
      b.addEventListener('click', () => add({ preset: p.key }));
      grid.append(b);
    });
    parts.push(grid);

    const form = el('form', 'side-form');
    const input = el('input');
    Object.assign(input, { id: 'side-url', type: 'text', placeholder: 'Any site: example.com', spellcheck: false, autocomplete: 'off', ariaLabel: 'Address of the site to add', value: typedText });
    const go = el('button', 'side-do', 'Add');
    form.append(input, go);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value.trim()) return input.focus();
      if (!(await add({ url: input.value.trim() }))) (input.classList.add('bad'), input.select());
    });
    input.addEventListener('input', () => input.classList.remove('bad'));
    parts.push(form);

    if (here) {
      const row = el('button', 'side-here');
      row.type = 'button';
      const text = el('span', 'tx');
      text.append(el('span', 'nm', `Add ${here.title}`), el('span', 'ad', here.site));
      row.append(picture({ icon: here.icon, name: here.title }), text);
      row.addEventListener('click', () => add({ current: true }));
      parts.push(row);
    }
    if (accounts.length) {
      const box = el('fieldset', 'side-as');
      box.append(el('legend', '', 'Sign in as'));
      for (const a of [{ id: '', name: 'Usual', color: '' }, ...accounts]) {
        const label = el('label');
        const radio = Object.assign(el('input'), { type: 'radio', name: 'side-as', checked: a.id === addAs });
        radio.addEventListener('change', () => (addAs = a.id));
        label.append(radio, ...(a.color ? [Object.assign(el('i'), { style: `background: ${a.color}` })] : []), el('span', '', a.name));
        box.append(label);
      }
      parts.push(box);
    }
    body.replaceChildren(...parts);
    if (hadFocus) body.querySelector('#side-url').focus();
  }

  // ---------------------------------------------------------------- the page check

  const open = new Set(['a:0']); // which findings are unfolded
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const LEVELS = { problem: 'Problem', warning: 'Worth fixing', tip: 'Tip' };

  function section(title, count, ...content) {
    const box = el('section', 'chk');
    const h = el('h3', '', title);
    if (count) h.append(el('span', 'chk-n', count));
    box.append(h, ...content);
    return box;
  }
  const fine = (text) => el('p', 'chk-ok', text);

  function drawCheck(c) {
    if (!c || !c.web) return body.replaceChildren(el('h2', '', 'Nothing to check here'), el('p', '', 'Open a website, and this shows what would trip people up, how its link looks when it’s shared, and what it wrote to the console.'));
    if (c.error) return body.replaceChildren(el('h2', '', 'This page can’t be checked'), el('p', '', 'Reload it and try again.'));
    if (c.checking && !c.issues.length && !c.share) return body.replaceChildren(el('p', 'chk-wait', 'Checking the page…'));

    const count = (level) => c.issues.filter((i) => i.level === level).reduce((n, i) => n + i.count, 0);
    const problems = count('problem');
    const warnings = count('warning');
    const errors = c.messages.filter((m) => m.level === 'error').reduce((n, m) => n + m.count, 0);
    const sum = el('div', 'chk-sum');
    for (const [n, label, tone] of [[problems, problems === 1 ? 'problem' : 'problems', 'problem'], [warnings, 'worth fixing', 'warning'], [errors, errors === 1 ? 'console error' : 'console errors', 'problem']]) {
      const cell = el('div', n ? tone : 'none');
      cell.append(el('b', '', n.toLocaleString()), el('span', '', label));
      sum.append(cell);
    }

    const list = c.issues.map((issue, i) => {
      const d = el('details', `chk-issue ${issue.level}`);
      d.open = open.has(`a:${i}`);
      d.addEventListener('toggle', () => open[d.open ? 'add' : 'delete'](`a:${i}`));
      const s = el('summary');
      s.append(Object.assign(el('i'), { title: LEVELS[issue.level] }), el('span', 'nm', issue.title), el('span', 'chk-n', issue.items.length ? issue.count.toLocaleString() : ''));
      d.append(s, el('p', '', issue.help));
      issue.items.forEach((item, k) => {
        const b = el('button', 'chk-item');
        b.type = 'button';
        b.title = 'Show it on the page';
        const text = el('span', 'tx');
        text.append(el('code', '', item.where));
        if (item.note) text.append(el('span', 'ad', item.note));
        b.innerHTML = WHERE;
        b.prepend(text);
        b.addEventListener('click', () => api.revealIssue(i, k));
        d.append(b);
      });
      if (issue.count > issue.items.length && issue.items.length) d.append(el('p', 'more', `and ${(issue.count - issue.items.length).toLocaleString()} more`));
      return d;
    });

    const parts = [sum, section('Accessibility', '', ...(list.length ? list : [fine('The automatic checks found nothing. They can’t catch everything: try the page with only the keyboard, too.')]))];
    if (c.share) {
      const card = el('div', `chk-card${c.share.large ? '' : ' small'}`);
      const shot = el('div', 'shot');
      if (c.share.picture) shot.append(Object.assign(el('img'), { src: c.share.picture, alt: '' }));
      else shot.append(el('span', '', c.share.image ? 'Loading the picture…' : 'No picture'));
      const text = el('div', 'tx');
      text.append(el('span', 'ad', c.share.site), el('b', '', c.share.title || '(no title)'), el('span', 'ds', c.share.description || '(no description)'));
      card.append(shot, text);
      const notes = c.share.notes.map((n) => {
        const p = el('p', `chk-note ${n.level}`);
        p.append(Object.assign(el('i'), { title: LEVELS[n.level] }), el('span', '', n.text));
        return p;
      });
      parts.push(section('When its link is shared', '', card, ...(notes.length ? notes : [fine('Title, description and picture are all there.')])));
    }
    const messages = [...c.messages].reverse().map((m) => {
      const row = el('div', `chk-msg ${m.level}`);
      row.append(el('code', '', m.text));
      const from = m.source ? m.source.replace(/^https?:\/\//, '').split(/[?#]/)[0].split('/').slice(-1)[0] || m.source.replace(/^https?:\/\//, '').slice(0, 40) : '';
      const foot = [from && `${from}:${m.line}`, m.count > 1 && plural(m.count, 'time')].filter(Boolean).join(' · ');
      if (foot) row.append(Object.assign(el('span', 'ad', foot), { title: m.source }));
      return row;
    });
    parts.push(section('Console', '', ...(messages.length ? messages : [fine('No errors or warnings.')])));
    body.replaceChildren(...parts);
  }

  // ---------------------------------------------------------------- size: presets, and dragging the edge

  const presetWidths = () => {
    const room = innerWidth - (document.body.classList.contains('vertical') && !document.body.classList.contains('bare') ? $('tabstrip').getBoundingClientRect().width : 0) - 3 * GAP;
    return [['Narrow', 340], ['Medium', 440], ['Wide', 620], ['Half', Math.round(room / 2)]];
  };

  function drawSizes() {
    const tiles = el('div', 'sz-tiles');
    tiles.role = 'radiogroup';
    tiles.ariaLabel = 'Panel size';
    const shares = { narrow: 0.26, medium: 0.34, wide: 0.43, half: 0.5 };
    for (const p of now.presets) {
      const b = el('button', now.preset === p.id ? 'on' : '');
      b.type = 'button';
      b.role = 'radio';
      b.ariaChecked = String(now.preset === p.id);
      const pic = el('span', `sz-pic${now.box.left ? ' left' : ''}`);
      pic.style.setProperty('--share', `${shares[p.id] * 100}%`);
      pic.append(el('i'), el('i'));
      b.append(pic, el('span', '', p.label));
      b.addEventListener('click', () => api.setSidePreset(p.id));
      tiles.append(b);
    }
    const sides = el('div', 'sz-side');
    for (const [left, label] of [[true, 'Left side'], [false, 'Right side']]) {
      const b = el('button', now.box.left === left ? 'on' : '', label);
      b.type = 'button';
      b.ariaPressed = String(now.box.left === left);
      b.addEventListener('click', () => api.placeSide(left));
      sides.append(b);
    }
    const at = document.activeElement && sizes.contains(document.activeElement) ? [...sizes.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    sizes.replaceChildren(tiles, sides, el('p', '', 'Or drag the panel’s edge to any width, and its bar to the other side.'));
    if (at >= 0) sizes.querySelectorAll('button')[at]?.focus();
    const { box } = now;
    const width = 292;
    Object.assign(sizes.style, { top: `${box.y + (now.kind === 'notes' ? 8 : 40)}px`, left: `${Math.max(8, Math.min(innerWidth - width - 8, box.x + box.width - width))}px`, width: `${width}px` });
  }
  function openSizes() {
    drawSizes();
    sizes.hidden = false;
    setOverlay();
    (sizes.querySelector('.sz-tiles .on') || sizes.querySelector('button')).focus();
  }
  function closeSizes() {
    if (sizes.hidden) return;
    const inside = sizes.contains(document.activeElement);
    sizes.hidden = true;
    setOverlay();
    if (inside) $('side-size')?.focus();
  }
  document.addEventListener('mousedown', (e) => !sizes.hidden && !sizes.contains(e.target) && !e.target.closest?.('#side-size') && closeSizes(), true);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !sizes.hidden && (closeSizes(), e.stopPropagation()));

  // The handle: any width; it catches gently on the presets (hold ⌥ to pass them by).
  let pull = null;
  let frame = 0;
  const widthAt = (e) => {
    const { box } = now;
    const raw = box.left ? e.clientX - pull.off - box.x : box.x + box.width - (e.clientX - pull.off);
    const near = e.altKey ? null : presetWidths().find(([, w]) => Math.abs(w - raw) <= 10);
    return { width: near ? near[1] : raw, name: near ? near[0] : '' };
  };
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const { box } = now;
    pull = { off: e.clientX - (box.left ? box.x + box.width : box.x), last: null };
    grip.setPointerCapture(e.pointerId);
    grip.classList.add('on');
  });
  grip.addEventListener('pointermove', (e) => {
    if (!pull) return;
    pull.last = widthAt(e);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (!pull) return;
      api.setSideWidth(pull.last.width, false);
      $('side-width').textContent = pull.last.name || `${Math.round(pull.last.width)}`;
      $('side-width').hidden = now.kind === 'notes';
    });
  });
  const letGo = () => {
    if (!pull) return;
    cancelAnimationFrame(frame);
    if (pull.last) pull.last.name === 'Half' ? api.setSidePreset('half') : api.setSideWidth(pull.last.width, true);
    pull = null;
    grip.classList.remove('on');
    $('side-width').hidden = true;
  };
  grip.addEventListener('pointerup', letGo);
  grip.addEventListener('lostpointercapture', letGo); // (also when the window loses the mouse half-way)
  grip.addEventListener('dblclick', () => {
    const at = now.presets.findIndex((p) => p.id === now.preset);
    api.setSidePreset(now.presets[(at + 1) % now.presets.length].id);
  });
  grip.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openSizes();
  });
  grip.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (step) api.setSideWidth(now.box.width + (now.box.left ? step : -step), true);
    else if (e.key === 'Enter' || e.key === ' ') openSizes();
    else return;
    e.preventDefault();
  });

  // The panel's bar: dragged across the window, the panel goes to the other side.
  const drop = $('side-drop');
  let carry = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button')) return;
    carry = { x: e.clientX, moved: false, left: now.box.left };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', (e) => {
    if (!carry) return;
    if (!carry.moved && Math.abs(e.clientX - carry.x) < 10) return;
    if (!carry.moved) {
      carry.moved = true;
      drop.hidden = false;
      setOverlay();
    }
    carry.left = e.clientX < innerWidth / 2;
    const { box } = now;
    const edge = box.left ? box.x : innerWidth - GAP - (box.x + box.width); // (vertical tabs keep their place)
    const page = document.querySelector('.page-frame')?.getBoundingClientRect();
    const start = box.left ? box.x : page ? page.left : GAP;
    Object.assign(drop.style, { top: `${box.y}px`, height: `${box.height}px`, width: `${box.width}px`, left: `${carry.left ? start : innerWidth - GAP - (box.left ? 0 : edge) - box.width}px` });
  });
  const putDown = () => {
    if (!carry) return;
    if (carry.moved) {
      drop.hidden = true;
      setOverlay();
      if (carry.left !== now.box.left) api.placeSide(carry.left);
    }
    carry = null;
  };
  head.addEventListener('pointerup', putDown);
  head.addEventListener('lostpointercapture', putDown);

  $('apps-btn').addEventListener('mousedown', (e) => e.preventDefault());
  $('apps-btn').addEventListener('click', () => api.toggleSideApps());
})();
