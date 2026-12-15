// Small DOM helpers shared by every screen. No framework on purpose.
import '@material/web/button/filled-button.js';
import '@material/web/button/filled-tonal-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/iconbutton/icon-button.js';
import '@material/web/iconbutton/filled-tonal-icon-button.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/dialog/dialog.js';
import '@material/web/switch/switch.js';
import '@material/web/progress/linear-progress.js';
import '@material/web/tabs/tabs.js';
import '@material/web/tabs/primary-tab.js';
import '@material/web/checkbox/checkbox.js';
import '@material/web/chips/chip-set.js';
import '@material/web/chips/assist-chip.js';
import '@material/web/divider/divider.js';
import '@material/web/fab/fab.js';

const PROPS = new Set(['value', 'checked', 'selected', 'disabled']);

export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}

const svgs = import.meta.glob(
  '/node_modules/@material-symbols/svg-400/outlined/{format_bold,format_italic,format_underlined,strikethrough_s,format_list_bulleted,format_list_numbered,checklist,format_quote,format_align_left,format_align_center,format_align_right,format_align_justify,undo,redo,link,image,table,horizontal_rule,format_color_text,ink_highlighter,format_clear,search,settings,menu,add,download,upload_file,cloud_upload,auto_awesome,edit_note,book_2,group,public,event_note,check_circle,warning,delete,close,light_mode,dark_mode,chevron_left,chevron_right,print,superscript,subscript,format_line_spacing,format_indent_increase,code,spellcheck,flag,task_alt,auto_fix_high,arrow_back,more_vert,description,dashboard,lightbulb,fullscreen,fullscreen_exit,history,send,check,content_copy,title,list_alt,view_kanban,person,draw,keyboard_arrow_up,keyboard_arrow_down,format_h1,format_h2,format_h3,subject}.svg',
  { query: '?raw', import: 'default', eager: true },
);
const icons = {};
for (const [p, v] of Object.entries(svgs)) icons[p.split('/').pop().slice(0, -4)] = v;
export const ic = (n) => h('span', { class: 'ic', html: icons[n] || '' });

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.flush = () => { clearTimeout(t); }; return d; };

export function iconBtn(name, title, onClick, extra = {}) {
  return h('md-icon-button', { title, 'aria-label': title, onClick, ...extra }, ic(name));
}

let toastEl, toastT;
export function toast(msg) {
  toastEl ||= document.body.appendChild(h('div', { class: 'toast' }));
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('show'), 3200);
}

/** actions: [{label, fn?, primary?}] — fn may return false to keep the dialog open. */
export function dialog(headline, body, actions = [{ label: 'Close' }]) {
  const d = h('md-dialog', {},
    h('div', { slot: 'headline' }, headline),
    h('div', { slot: 'content', class: 'dlg-body' }, body),
    h('div', { slot: 'actions' }, actions.map((a) => h('md-text-button', {
      onClick: async () => { if (a.fn && (await a.fn()) === false) return; d.close(); },
    }, a.label))));
  d.addEventListener('closed', () => d.remove());
  document.body.append(d);
  d.show();
  return d;
}

export function field(label, value = '', opts = {}) {
  return h('md-outlined-text-field', { label, value, ...opts });
}

export function download(name, mime, b64) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
