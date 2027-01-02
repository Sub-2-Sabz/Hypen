// Sheets for the writer: scene outline, writing insights and the snippet picker.
import { h, ic, btn, sheet, toast, fmt } from './lib.js';
import { S, saveSettings, snapshot } from './state.js';
import { parseScenes, moveScene } from './outline.js';
import { insights, tips } from './insights.js';
import { snippetsSheet } from './learnpanel.js';

/** Scenes of the open chapter. `api`: { html(), setHtml(html), jump(blockIndex), breakHere(), words(sceneBody) }. */
export function outlineSheet(api) {
  const body = h('div', { class: 'col', style: { gap: '8px' } });
  const draw = () => {
    const scenes = parseScenes(api.html());
    const total = scenes.reduce((n, s) => n + s.words, 0) || 1;
    body.replaceChildren(
      h('p', { class: 't-small muted' }, scenes.length > 1 ? 'Tap a scene to jump to it. Use the arrows to move it.' : 'Add a scene break (* * *) and your chapter appears here as scenes.'),
      ...scenes.map((sc, i) => h('div', { class: 'scene-row', style: { '--w': Math.max(4, Math.round(sc.words / total * 100)) + '%' } },
        h('button', { class: 'scene-main sl', onClick: () => { api.jump(sc.block); s.close(); } },
          h('span', { class: 'scene-n' }, String(i + 1)),
          h('span', { class: 'scene-t' }, h('b', { class: 'ellipsis' }, sc.title), h('span', { class: 't-small muted ellipsis2' }, sc.snippet || 'Empty'),
            h('span', { class: 'scene-bar' }), h('span', { class: 't-small muted' }, `${fmt(sc.words)} words`))),
        scenes.length > 1 ? h('div', { class: 'scene-mv' },
          h('button', { class: 'icon-btn', 'aria-label': 'Move scene up', disabled: i === 0, onClick: () => mv(i, i - 1) }, ic('up2')),
          h('button', { class: 'icon-btn', 'aria-label': 'Move scene down', disabled: i === scenes.length - 1, onClick: () => mv(i, i + 1) }, ic('down'))) : null)));
  };
  const mv = (from, to) => {
    snapshot(S.book, 'Before moving a scene');
    api.setHtml(moveScene(api.html(), from, to));
    draw();
  };
  draw();
  const s = sheet({ title: 'Scenes', cls: 'outline-sheet', body, actions: (close) => [btn('Add scene break here', () => { api.breakHere(); close(); }, 'text', 'outline'), btn('Done', close, 'text')] });
  return s;
}

const bar = (pct) => h('span', { class: 'ins-bar' }, h('i', { style: { width: Math.min(100, Math.round(pct)) + '%' } }));

/** What the chapter looks like from the outside. `getText` returns the plain text. `find(word)` highlights a word. */
export function insightsSheet(getText, find = () => {}) {
  const r = insights(getText());
  const chip = (w, n) => h('button', { class: 'chip sl', onClick: () => { s.close(); find(w); } }, w, h('span', { class: 'badge' }, String(n)));
  const stat = (label, value, sub) => h('div', { class: 'ins-stat' }, h('div', { class: 'ins-v' }, value), h('div', { class: 't-small muted' }, label), sub ? h('div', { class: 't-small muted' }, sub) : null);
  const body = h('div', { class: 'col', style: { gap: '14px' } },
    h('div', { class: 'ins-grid' },
      stat('words', fmt(r.words)),
      stat('reading ease', r.readability ? String(r.readability.score) : '—', r.readability ? `${r.readability.label} · grade ${r.readability.grade}` : 'needs 30+ words'),
      stat('sentence length', r.rhythm ? String(r.rhythm.avg) : '—', r.rhythm ? `longest ${r.rhythm.longest}` : ''),
      stat('dialogue', Math.round(r.dialogue * 100) + '%')),
    h('div', { class: 'card outlined col', style: { gap: '4px' } }, ...tips(r).map(t => h('div', { class: 't-body' }, '• ' + t))),
    r.rhythm && h('div', {}, h('div', { class: 'sect' }, 'Sentence rhythm'),
      ...r.rhythm.buckets.map((n, i) => h('div', { class: 'ins-row' }, h('span', { class: 't-small muted' }, r.rhythm.labels[i] + ' words'), bar(n / Math.max(...r.rhythm.buckets) * 100), h('span', { class: 't-small' }, String(n))))),
    r.repeats.top.length ? h('div', {}, h('div', { class: 'sect' }, 'Words you lean on'), h('div', { class: 'row wrap', style: { gap: '6px' } }, r.repeats.top.map(t => chip(t.word, t.n)))) : null,
    r.repeats.phrases.length ? h('div', {}, h('div', { class: 'sect' }, 'Repeated phrases'), h('div', { class: 'row wrap', style: { gap: '6px' } }, r.repeats.phrases.map(t => chip(t.phrase, t.n)))) : null,
    h('div', {}, h('div', { class: 'sect' }, 'Habits'),
      h('div', { class: 't-small muted' }, `${r.habits.adverbs} -ly adverbs (${r.habits.adverbsPer1k} per 1,000 words) · ${r.habits.filters} filter words like saw, felt, noticed (${r.habits.filtersPer1k} per 1,000)`),
      h('div', { class: 'row wrap', style: { gap: '6px', marginTop: '6px' } }, [...r.habits.topAdverbs, ...r.habits.topFilters].map(t => chip(t.word, t.n)))));
  const s = sheet({ title: 'Writing insights', cls: 'insights-sheet', body, actions: (close) => [btn('Done', close, 'text')] });
  return s;
}

/** Tap a snippet to insert it at the caret. */
export function snippetPicker(insert) {
  const list = S.settings.snippets;
  const body = h('div', { class: 'col', style: { gap: '8px' } },
    list.length ? list.map(sn => h('button', { class: 'card outlined sl row', style: { gap: '10px', textAlign: 'left', alignItems: 'center' }, onClick: () => { s.close(); insert(sn.x); } },
      h('code', { class: 'chip' }, sn.t), h('span', { class: 'grow t-body ellipsis2' }, sn.x))) : h('p', { class: 't-body muted' }, 'No snippets yet. Add one and type its code anywhere to expand it.'));
  const s = sheet({ title: 'Snippets', body, actions: (close) => [btn('Manage', () => { close(); snippetsSheet(); }, 'text', 'tune'), btn('Done', close, 'text')] });
  return s;
}
