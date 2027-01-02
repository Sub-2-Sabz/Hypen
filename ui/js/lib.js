// Small reusable UI toolkit: element builder, icons, sheets, menus, toasts.
import { pushBack } from './back.js';
// Let callers pass conditionals (null/false) and nested arrays to append/replaceChildren.
for (const m of ['append', 'prepend', 'replaceChildren']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...k) { return orig.apply(this, k.flat(Infinity).filter(c => c != null && c !== false)); };
}
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v || {})) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmt = (n) => Number(n || 0).toLocaleString('en-US');
export const today = () => new Date().toISOString().slice(0, 10);
export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); };
  d.cancel = () => clearTimeout(t);
  return d;
}

const P = {
  write: 'M4 20l1.2-4.2L16 5a2.1 2.1 0 0 1 3 3L8.2 18.8 4 20z M14 7l3 3',
  plan: 'M4 5h5v14H4z M10 5h5v9h-5z M16 5h4v12h-4z',
  ai: 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z M18 15l.8 2.2 2.2.8-2.2.8L18 21l-.8-2.2-2.2-.8 2.2-.8z',
  publish: 'M12 16V4 M7 9l5-5 5 5 M5 20h14',
  download: 'M12 4v12 M7 11l5 5 5-5 M5 20h14',
  library: 'M5 4v16 M10 4v16 M15 6.5l3.5 13.5 M3 20h18',
  settings: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4v6 M9 14v6',
  back: 'M15 5l-7 7 7 7', add: 'M12 5v14 M5 12h14', menu: 'M4 7h16 M4 12h16 M4 17h16',
  more: 'M12 5.5v.01 M12 12v.01 M12 18.5v.01', close: 'M6 6l12 12 M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4',
  undo: 'M9 14L4 9l5-5 M4 9h9a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5 M20 9h-9a6 6 0 0 0 0 12h3',
  ul: 'M9 7h11 M9 12h11 M9 17h11 M4.5 7v.01 M4.5 12v.01 M4.5 17v.01', ol: 'M10 7h10 M10 12h10 M10 17h10 M4 6l1.5-1v5 M4 14h3l-3 3.5h3',
  quote: 'M8 17c-2.2 0-3.5-1.2-3.5-3.5C4.5 10 6 8 9 7 M17 17c-2.2 0-3.5-1.2-3.5-3.5C13.5 10 15 8 18 7',
  left: 'M4 6h16 M4 10h10 M4 14h16 M4 18h10', center: 'M4 6h16 M7 10h10 M4 14h16 M7 18h10', right: 'M4 6h16 M10 10h10 M4 14h16 M10 18h10', justify: 'M4 6h16 M4 10h16 M4 14h16 M4 18h16',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9v.01', table: 'M4 5h16v14H4z M4 10h16 M4 15h16 M10 5v14',
  color: 'M6 17L12 5l6 12 M8.2 13h7.6 M5 21h14', mark: 'M13 4l7 7-8 8-7-7z M4 21h8', clear: 'M7 5h11 M13 5l-3 14 M5 21L21 3',
  pagebreak: 'M4 12h3 M10.5 12h3 M17 12h3 M7 4h10v5 M7 20h10v-5',
  bolt: 'M13 3L5 13h6l-1 8 8-10h-6z',
  outline: 'M4 6h16 M4 12h10 M4 18h13 M18 15l3 3-3 3',
  wand: 'M5 19L15 9 M14 4v3 M12.5 5.5h3 M19 9v3 M17.5 10.5h3 M8 3v2 M7 4h2',
  trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9z M5 15V4h11',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6 M17 11a2.5 2.5 0 1 0 0-5 M17 14c2.5 0 4 2 4 5',
  warn: 'M12 4l9 16H3z M12 10v4 M12 17v.01', send: 'M4 12L20 4l-6 16-3-7z',
  down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', outline: 'M5 6h14 M5 12h9 M5 18h12',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6', file: 'M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6', focus: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  chev: 'M9 6l6 6-6 6', upload: 'M12 16V4 M6 10l6-6 6 6 M4 20h16', chat: 'M4 5h16v11H9l-5 4z', tag: 'M3 12V4h8l10 10-8 8z M7.5 8.5h.01',
  up2: 'M12 19V5 M6 11l6-6 6 6', down2: 'M12 5v14 M6 13l6 6 6-6', edit: 'M4 20l1.2-4.2L16 5a2.1 2.1 0 0 1 3 3L8.2 18.8 4 20z',
  dict: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11 M9 8h6',
  bulb: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  refresh: 'M20 11a8 8 0 0 0-14.5-4.2L4 9 M4 4v5h5 M4 13a8 8 0 0 0 14.5 4.2L20 15 M20 20v-5h-5',
  apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  tune: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4v6 M9 14v6',
  palette: 'M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A3.7 3.7 0 0 0 21 10.7C21 6.4 17 3 12 3z M7.5 11h.01 M10 7.5h.01 M14.5 7.5h.01',
  pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6z M12 13v7',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3 19c0-3 2.7-5 6-5s6 2 6 5 M16 11a2.6 2.6 0 1 0 0-5.2 M17 14c2.4.3 4 2 4 5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  scan: 'M4 8V5h3 M17 5h3v3 M20 16v3h-3 M7 19H4v-3 M8 12h8',
  flame: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  book: 'M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z M5 18a2 2 0 0 1 2-2h12',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  home: 'M4 11l8-7 8 7 M6 10v10h12V10', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  stats: 'M5 20V10 M12 20V4 M19 20v-7', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1z M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1',
  sub: 'M5 5l8 10 M13 5L5 15 M16 17h4l-4 4h4', sup: 'M5 8l8 10 M13 8L5 18 M16 3h4l-4 4h4',
};
export const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n] || P.more}"${n === 'more' ? ' stroke-width="3"' : ''}/></svg>`;
export const ic = (n) => h('span', { html: icon(n), style: { display: 'contents' } });

export const btn = (label, onClick, cls = '', ico) => h('button', { class: `btn sl ${cls}`, onClick }, ico && ic(ico), label);
export const iconBtn = (ico, label, onClick, extra = {}) => h('button', { class: 'icon-btn sl', 'aria-label': label, title: label, onClick, html: icon(ico), ...extra });

const layer = () => document.getElementById('layer');

/** Bottom sheet on phones, dialog on larger screens. */
export function sheet({ title, body, actions, cls = '', onClose }) {
  const scrim = h('div', { class: 'scrim' });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true; unback(); document.removeEventListener('keydown', esc);
    el.classList.add('leaving'); scrim.classList.add('leaving');
    const done = () => { el.remove(); scrim.remove(); };
    matchMedia('(prefers-reduced-motion: reduce)').matches ? done() : setTimeout(done, 170);
    onClose?.();
  };
  const esc = (e) => e.key === 'Escape' && close();
  const unback = pushBack(close);
  const el = h('div', { class: `sheet ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
    title && h('div', { class: 'sh' }, title),
    h('div', { class: 'sb' }, body),
    actions && h('div', { class: 'sa' }, typeof actions === 'function' ? actions(close) : actions));
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', esc);
  layer().append(scrim, el);
  return { close, el };
}

/** Pick from a list of {label, icon, onSelect, sub, danger}. */
export function menu(items, title) {
  const s = sheet({
    title, cls: 'menu-sheet',
    body: h('div', { class: 'list' }, items.filter(Boolean).map(it => it.divider ? h('hr', { class: 'divider' }) :
      h('button', { class: `li sl ${it.selected ? 'sel' : ''}`, style: it.danger ? { color: 'var(--error)' } : null, onClick: () => { s.close(); it.onSelect?.(); } },
        it.icon && h('span', { class: 'lead', html: icon(it.icon) }),
        h('span', { class: 'grow' }, it.label, it.sub && h('div', { class: 'sub' }, it.sub)),
        it.selected && h('span', { class: 'lead', html: icon('check') })))),
  });
  return s;
}

export function toast(text, action) {
  document.querySelectorAll('.snack').forEach(n => n.remove());
  const el = h('div', { class: 'snack', role: 'status' }, h('span', { class: 'grow' }, text),
    action && h('button', { onClick: () => { action.onClick(); el.remove(); } }, action.label));
  layer().append(el);
  setTimeout(() => el.remove(), action ? 7000 : 3500);
}

export function confirmSheet(title, message, okLabel = 'Delete', danger = true) {
  return new Promise(res => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; res(v); } };
    sheet({ title, body: h('p', { class: 't-body muted' }, message), onClose: () => finish(false),
      actions: (close) => [btn('Cancel', () => close(), 'text'), btn(okLabel, () => { finish(true); close(); }, danger ? 'danger' : '')] });
  });
}

/** Label + control wrapper with the floating label. */
export const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);
export const input = (props) => h('input', props);
export const textarea = (props) => h('textarea', props);
export const select = (opts, value, onChange) => h('select', { onChange: e => onChange(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
export const seg = (opts, value, onChange) => {
  const wrap = h('div', { class: 'seg', role: 'group' });
  const draw = (v) => { wrap.replaceChildren(...opts.map(([val, label]) => h('button', { 'aria-pressed': String(val === v), onClick: () => { onChange(val); draw(val); } }, label))); };
  draw(value);
  return wrap;
};
export const switchRow = (label, sub, checked, onChange) => h('label', { class: 'li' },
  h('span', { class: 'grow' }, label, sub && h('div', { class: 'sub' }, sub)),
  h('input', { class: 'switch', type: 'checkbox', checked, onChange: e => onChange(e.target.checked) }));
export const bars = () => h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));

/** Words that rise into place one after another. `base` delays the whole line (in word steps). */
export const riseWords = (text, base = 0) => h('span', { class: 'rise-line' }, String(text).split(' ').flatMap((w, i) => [h('span', { class: 'rise-w', style: { '--i': base + i } }, h('i', {}, w)), ' ']));
