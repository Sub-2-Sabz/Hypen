// Settings sheets for what autocorrect has learned and for your snippets.
import { h, ic, btn, sheet, toast, field, input, textarea } from './lib.js';
import { S, saveSettings } from './state.js';
import { saveSnippet, DEFAULT_SNIPPETS } from './snippets.js';

const chipList = (items, onRemove, empty) => h('div', { class: 'row wrap', style: { gap: '6px' } },
  items.length ? items.map(([label, key]) => h('button', { class: 'chip sl', 'aria-label': `Remove ${label}`, onClick: () => onRemove(key) }, label, ic('close')))
    : h('p', { class: 't-small muted' }, empty));

/** What autocorrect learned: words to leave alone and fixes it now makes by itself. */
export function learnedSheet() {
  const L = S.settings.learn;
  const body = h('div', { class: 'col', style: { gap: '12px' } });
  const draw = () => {
    body.replaceChildren(
      h('p', { class: 't-small muted' }, 'Undo a correction right after it happens and HyPen leaves that word alone. Pick the same fix twice from the underline menu and it starts fixing it for you.'),
      h('div', { class: 'sect' }, `Fixes it makes for you (${Object.keys(L.fixes).length})`),
      chipList(Object.entries(L.fixes).map(([k, v]) => [`${k} → ${v}`, k]), k => { delete L.fixes[k]; saveSettings(); draw(); }, 'None yet.'),
      h('div', { class: 'sect' }, `Words it leaves alone (${L.never.length})`),
      chipList(L.never.map(w => [w, w]), w => { L.never.splice(L.never.indexOf(w), 1); saveSettings(); draw(); }, 'None yet.'));
  };
  draw();
  sheet({ title: 'What autocorrect learned', body, actions: (close) => [btn('Done', close, 'text')] });
}

/** Add, edit and remove snippets. */
export function snippetsSheet() {
  const list = S.settings.snippets;
  const body = h('div', { class: 'col', style: { gap: '12px' } });
  let trig, text;
  const draw = () => {
    trig = input({ placeholder: ';scene', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Code' });
    text = textarea({ rows: 3, placeholder: 'What it should expand to', 'aria-label': 'Expands to' });
    body.replaceChildren(
      h('p', { class: 't-small muted' }, 'Type a code, then a space or punctuation, and it expands in place. Codes start with ; so they never clash with normal words.'),
      h('div', { class: 'sect' }, `Your snippets (${list.length})`),
      list.length ? h('div', { class: 'col', style: { gap: '6px' } }, list.map((sn, i) => h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
        h('code', { class: 'chip' }, sn.t), h('span', { class: 'grow t-small ellipsis' }, sn.x.replace(/\n/g, ' ↵ ')),
        h('button', { class: 'icon-btn', 'aria-label': `Remove ${sn.t}`, onClick: () => { list.splice(i, 1); saveSettings(); draw(); } }, ic('close'))))) : h('p', { class: 't-small muted' }, 'No snippets yet.'),
      h('div', { class: 'sect' }, 'Add one'),
      field('Code', trig), field('Expands to', text),
      btn('Save snippet', () => {
        const err = saveSnippet(list, trig.value, text.value);
        if (err) return toast(err);
        saveSettings(); toast('Snippet saved.'); draw();
      }, '', 'check'),
      btn('Restore the starter snippets', () => { for (const d of DEFAULT_SNIPPETS) saveSnippet(list, d.t, d.x); saveSettings(); draw(); }, 'text'));
  };
  draw();
  sheet({ title: 'Snippets', body, actions: (close) => [btn('Done', close, 'text')] });
}
