// Typography: the settings that shape how the manuscript looks. Shared by Settings and the editor.
import { h, ic, btn, sheet, toast, field, input, seg, switchRow } from './lib.js';
import { S, saveSettings } from './state.js';
import { allFonts, ensureFont, stack, addCustomFont, removeCustomFont, isGoogle, customFonts } from './fonts.js';
import { pickFile } from './bridge.js';

export const TONES = [
  ['auto', 'Match theme', null, null], ['white', 'White', '#ffffff', '#141414'], ['warm', 'Warm', '#fbf7ee', '#2a241b'],
  ['sepia', 'Sepia', '#f1e4c8', '#3b2f1e'], ['grey', 'Grey', '#d9d9d9', '#161616'], ['night', 'Night', '#16181c', '#d8d6cf'],
];

/** Write the typography settings onto an element as CSS variables. */
export function applyTypography(el, s = S.settings) {
  const set = (k, v) => v == null ? el.style.removeProperty(k) : el.style.setProperty(k, v);
  set('--fs', s.fontSize + 'px');
  set('--lh', s.lineHeight);
  set('--page-w', s.pageWidth + 'px');
  set('--book-font', stack(s.font));
  set('--para-gap', (s.paraGap ?? 0.7) + 'em');
  set('--ls', (s.letterSpacing || 0) + 'em');
  const tone = TONES.find(t => t[0] === s.tone);
  set('--page', tone?.[2] || null);
  set('--page-on', tone?.[3] || null);
  el.classList.toggle('indent', !!s.indent);
  el.classList.toggle('justify', !!s.justify);
  el.classList.toggle('hyphens', !!s.hyphens);
  if (isGoogle(s.font)) ensureFont(s.font);
}

/** Searchable grouped font list. `onPick(name)` is called with the font name. */
export function fontPicker({ value, onPick, removable = false, search = true }) {
  const wrap = h('div', { class: 'stack', style: { gap: '8px' } });
  const q = input({ type: 'search', placeholder: 'Search fonts', 'aria-label': 'Search fonts' });
  const list = h('div', { class: 'fontlist' });
  let cur = value;
  const draw = () => {
    const term = q.value.trim().toLowerCase();
    const groups = {};
    allFonts().filter(f => !term || f.name.toLowerCase().includes(term)).forEach(f => (groups[f.group] ||= []).push(f));
    list.replaceChildren(...Object.entries(groups).flatMap(([g, fonts]) => [
      h('div', { class: 't-label muted' }, g),
      h('div', { class: 'row wrap' }, fonts.map(f => h('button', {
        class: 'chip sl fontchip', 'aria-pressed': String(f.name === cur), style: { fontFamily: stack(f.name) },
        onClick: async () => { cur = f.name; draw(); toast(isGoogle(f.name) ? `Loading ${f.name}…` : `${f.name} selected.`); const ok = await ensureFont(f.name); onPick(f.name); if (!ok) toast(`${f.name} needs internet the first time. It will look normal until it loads.`); },
      }, f.name))),
    ]));
    if (!list.children.length) list.append(h('p', { class: 'muted t-small' }, 'No fonts match.'));
  };
  q.addEventListener('input', draw);
  const addOwn = btn('Add your own font file', async () => {
    const f = await pickFile('.ttf,.otf,.woff,.woff2,font/*');
    if (!f) return;
    try { const n = await addCustomFont(f); cur = n; draw(); onPick(n); toast(`${n} added.`); } catch { toast('That file is not a font HyPen can read. Try a .ttf, .otf or .woff2 file.'); }
  }, 'outlined');
  wrap.append(...(search ? [q] : []), list, addOwn);
  if (removable && customFonts().length) wrap.append(h('div', { class: 'row wrap' }, customFonts().map(n => h('button', { class: 'chip sl', onClick: async () => { await removeCustomFont(n); toast(`${n} removed.`); draw(); } }, `Remove ${n}`))));
  draw();
  return wrap;
}

const slider = (label, key, min, max, step, show, after) => {
  const out = h('span', { class: 't-small muted' }, show(S.settings[key]));
  const inp = input({ type: 'range', min, max, step, value: S.settings[key] ?? 0, 'aria-label': label, style: { padding: 0 }, onInput: e => { S.settings[key] = +e.target.value; out.textContent = show(+e.target.value); saveSettings(); after?.(); } });
  return h('label', { class: 'field' }, h('span', { class: 'row', style: { justifyContent: 'space-between' } }, label, out), inp);
};

/** The full typography editor, as a body that can sit in a sheet or on the Settings screen. */
export function typographyPanel() {
  const root = h('div', { class: 'stack' });
  const sample = h('div', { class: 'type-sample page' }, h('p', {}, 'The tide came in quietly, the way it always did when no one was watching. “You’re late,” she said, not turning around.'), h('p', {}, 'Rain pressed its fingers against the glass.'));
  const draw = () => {
    const s = S.settings;
    applyTypography(sample);
    sample.classList.add('body-like');
    root.replaceChildren(
      sample,
      h('div', { class: 't-label muted' }, 'Font'),
      fontPicker({ value: s.font, removable: true, onPick: (n) => { s.font = n; saveSettings(); applyTypography(sample); } }),
      slider('Text size', 'fontSize', 14, 30, 1, v => v + ' px', () => applyTypography(sample)),
      slider('Line spacing', 'lineHeight', 1.2, 2.4, 0.05, v => (+v).toFixed(2), () => applyTypography(sample)),
      slider('Space between paragraphs', 'paraGap', 0, 2, 0.1, v => (+v).toFixed(1) + ' em', () => applyTypography(sample)),
      slider('Letter spacing', 'letterSpacing', -0.02, 0.12, 0.005, v => (+v * 100).toFixed(1) + '%', () => applyTypography(sample)),
      slider('Page width', 'pageWidth', 520, 980, 20, v => v + ' px'),
      h('div', { class: 't-label muted' }, 'Page colour'),
      h('div', { class: 'row wrap' }, TONES.map(([k, label, bg, fg]) => h('button', { class: 'chip sl tone', 'aria-pressed': String((s.tone || 'auto') === k), style: bg ? { background: bg, color: fg } : null, onClick: () => { s.tone = k; saveSettings(); draw(); } }, label))),
      h('div', { class: 'list' },
        switchRow('Indent first line', 'Book-style paragraphs', !!s.indent, v => { s.indent = v; saveSettings(); applyTypography(sample); }),
        switchRow('Justify text', 'Straight edges on both sides', !!s.justify, v => { s.justify = v; saveSettings(); applyTypography(sample); }),
        switchRow('Hyphenate long words', 'Fewer gaps in justified text', !!s.hyphens, v => { s.hyphens = v; saveSettings(); applyTypography(sample); })),
      btn('Reset typography', () => { Object.assign(s, { font: 'Book serif', fontSize: 19, lineHeight: 1.75, paraGap: 0.7, letterSpacing: 0, pageWidth: 760, tone: 'auto', indent: false, justify: false, hyphens: false }); saveSettings(); draw(); }, 'text'));
  };
  draw();
  return root;
}

export function typographySheet() {
  sheet({ title: 'Page and text', cls: 'tall', body: typographyPanel(), actions: (close) => [btn('Done', close)] });
}
