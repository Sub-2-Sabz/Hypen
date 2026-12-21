// Dictionary and word finder: definitions, thesaurus, reverse dictionary, rhymes, Wikipedia,
// an offline writer's word bank and AI suggestions in context. One panel, used as a main-menu page,
// a sheet from the editor, and a desktop side tab.
import { h, ic, icon, iconBtn, btn, sheet, toast, field, input, textarea, debounce, bars } from './lib.js';
import { S } from './state.js';
import { kvGet, kvSet } from './store.js';
import { aiReady, ask } from './ai.js';
import { openUrl } from './bridge.js';
import { searchBank, bankGroups } from './wordbank.js';

const TABS = [['define', 'Define'], ['similar', 'Find words'], ['bank', 'Word bank'], ['wiki', 'Wiki'], ['ai', 'Ask AI']];
const SIMILAR = [['ml', 'Means like'], ['rel_syn', 'Synonyms'], ['rel_ant', 'Opposites'], ['rel_jjb', 'Describing words'], ['rel_trg', 'Often paired'], ['rel_rhy', 'Rhymes'], ['sl', 'Sounds like']];

const mem = new Map();
/** GET JSON with a timeout, an in-memory cache and an offline fallback from the last good answer. */
async function getJson(url) {
  if (mem.has(url)) return mem.get(url);
  const key = 'dict:' + url;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    if (res.status === 404) { mem.set(url, null); return null; }
    if (!res.ok) throw new Error(`The service answered ${res.status}.`);
    const j = await res.json();
    mem.set(url, j); kvSet(key, j).catch(() => {});
    return j;
  } catch (e) {
    const old = await kvGet(key).catch(() => null);
    if (old) return old;
    const err = new Error('offline'); err.offline = true; throw err;
  }
}
const enc = encodeURIComponent;
export const lookupDefinition = (w) => getJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${enc(w.trim().toLowerCase())}`);
export const lookupSimilar = (rel, w) => getJson(`https://api.datamuse.com/words?${rel}=${enc(w.trim())}&max=48${rel === 'ml' ? '&md=d' : ''}`);
const wikiSearch = (q) => getJson(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${enc(q)}&limit=6&namespace=0&format=json&origin=*`);
const wikiSummary = (t) => getJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${enc(t.replace(/ /g, '_'))}`);

/** Parse the model's "word - nuance" lines. */
export function parseWordLines(text) {
  return String(text).split('\n').map(l => l.replace(/^[\s\-*•\d.)]+/, '').trim()).filter(Boolean).map(l => {
    const m = /^(.{1,40}?)\s+[-–—:]\s+(.+)$/.exec(l);
    return m ? { word: m[1].replace(/[*_`]/g, '').trim(), note: m[2].replace(/[*_`]/g, '').trim() } : { word: l.replace(/[*_`]/g, '').slice(0, 40), note: '' };
  }).slice(0, 10);
}

/**
 * onUse(word) is called when the writer taps "Use"; without it the word is copied.
 * `word`/`sentence` seed the search and the AI tab.
 */
export function wordsPanel({ word = '', sentence = '', onUse, compact = false } = {}) {
  const root = h('div', { class: `words ${compact ? 'compact' : ''}` });
  let q = word, tab = word ? 'define' : 'bank', rel = 'ml', picked = '', token = 0, want = '';
  const body = h('div', { class: 'words-body' });
  const dock = h('div', { class: 'words-dock hide' });
  const box = input({ value: q, placeholder: 'Look up a word or idea', 'aria-label': 'Word to look up', enterkeyhint: 'search', autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false',
    onKeydown: e => { if (e.key === 'Enter') go(box.value); } });
  const tabsEl = h('div', { class: 'chips-row', role: 'tablist' });
  root.append(h('div', { class: 'words-search' }, ic('search'), box, iconBtn('close', 'Clear', () => { box.value = ''; q = ''; pick(''); box.focus(); draw(); }, { class: 'icon-btn sl sm' })), tabsEl, body, dock);

  const pick = (w) => {
    picked = w;
    dock.classList.toggle('hide', !w);
    dock.replaceChildren(h('b', { class: 'grow' }, w),
      btn('Define', () => { box.value = w; go(w, 'define'); }, 'text'),
      btn(onUse ? 'Use' : 'Copy', () => { if (onUse) onUse(w); else { navigator.clipboard?.writeText(w); toast(`“${w}” copied.`); } }, 'tonal', onUse ? 'check' : 'copy'));
  };
  const chip = (w, note) => h('button', { class: `chip sl word ${picked === w ? 'on' : ''}`, title: note || '', onClick: () => { pick(w); body.querySelectorAll('.word').forEach(b => b.classList.toggle('on', b.dataset.w === w)); } }, w, note ? h('span', { class: 'note' }, note) : null);
  const chipEl = (w, note) => { const c = chip(w, note); c.dataset.w = w; return c; };
  const loading = () => h('div', { class: 'empty', style: { padding: '28px' } }, bars());
  const offline = () => h('div', { class: 'card outlined t-small' }, 'No connection, so online lookups are unavailable. The Word bank tab works offline.');
  const none = (t) => h('p', { class: 't-small muted', style: { padding: '8px 2px' } }, t);

  function go(w, t) {
    q = String(w || '').trim();
    if (t) tab = t;
    box.value = q;
    draw();
  }
  function drawTabs() {
    tabsEl.replaceChildren(...TABS.filter(([k]) => k !== 'ai' || true).map(([k, l]) => h('button', { class: `chip sl ${tab === k ? 'on' : ''}`, role: 'tab', 'aria-selected': String(tab === k), onClick: () => { tab = k; draw(); } }, l)));
  }

  async function draw() {
    drawTabs();
    const my = ++token;
    const stale = () => my !== token;
    if (tab === 'bank') return drawBank();
    if (tab === 'ai') return drawAi();
    if (!q) { body.replaceChildren(h('div', { class: 'empty', style: { padding: '24px' } }, ic('dict'), h('p', {}, tab === 'wiki' ? 'Search Wikipedia for places, history, creatures, jobs: anything you need to get right.' : tab === 'similar' ? 'Type a word, or describe the idea: “very tired”, “walks quietly”.' : 'Type a word to see its meaning, how it sounds and how it is used.'))); return; }
    body.replaceChildren(loading());
    try {
      if (tab === 'define') {
        const data = await lookupDefinition(q);
        if (stale()) return;
        if (!Array.isArray(data) || !data.length) { body.replaceChildren(none(`No definition found for “${q}”.`), btn('Find similar words', () => { tab = 'similar'; draw(); }, 'tonal')); return; }
        const e = data[0], audio = (data.flatMap(d => d.phonetics || []).find(p => p.audio) || {}).audio;
        body.replaceChildren(
          h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 't-display', style: { fontSize: '28px' } }, e.word), h('div', { class: 'muted' }, e.phonetic || (data.flatMap(d => d.phonetics || []).find(p => p.text) || {}).text || '')),
            audio && iconBtn('ai', 'Hear it', () => { try { new Audio(audio.startsWith('//') ? 'https:' + audio : audio).play(); } catch { /* blocked */ } })),
          ...data.flatMap(d => d.meanings || []).map(m => h('section', { class: 'meaning' }, h('div', { class: 'pos' }, m.partOfSpeech),
            h('ol', {}, (m.definitions || []).slice(0, 4).map(d => h('li', {}, d.definition, d.example ? h('div', { class: 'ex' }, `“${d.example}”`) : null))),
            [...new Set([...(m.synonyms || []), ...(m.definitions || []).flatMap(d => d.synonyms || [])])].slice(0, 10).length ? h('div', { class: 'row wrap' }, h('span', { class: 't-label muted' }, 'Similar'), [...new Set([...(m.synonyms || []), ...(m.definitions || []).flatMap(d => d.synonyms || [])])].slice(0, 10).map(w => chipEl(w))) : null)),
          e.sourceUrls?.[0] ? h('button', { class: 'chip sl', onClick: () => openUrl(e.sourceUrls[0]) }, ic('external'), 'Source') : null);
      } else if (tab === 'similar') {
        const modes = h('div', { class: 'chips-row' }, SIMILAR.map(([k, l]) => h('button', { class: `chip sl ${rel === k ? 'on' : ''}`, onClick: () => { rel = k; draw(); } }, l)));
        const list = await lookupSimilar(rel, q);
        if (stale()) return;
        body.replaceChildren(modes, Array.isArray(list) && list.length ? h('div', { class: 'row wrap word-cloud' }, list.map(x => chipEl(x.word, rel === 'ml' && x.defs?.[0] ? x.defs[0].replace(/^\w+\t/, '').slice(0, 40) : ''))) : none(`Nothing found for “${q}”. Try a simpler word.`));
      } else if (tab === 'wiki') {
        const r = await wikiSearch(q);
        if (stale()) return;
        const titles = (r && r[1]) || [];
        if (!titles.length) { body.replaceChildren(none(`No Wikipedia page found for “${q}”.`)); return; }
        const sum = await wikiSummary(titles[0]);
        if (stale()) return;
        body.replaceChildren(
          sum ? h('article', { class: 'wiki-card' }, sum.thumbnail?.source ? h('img', { src: sum.thumbnail.source, alt: '', loading: 'lazy' }) : null, h('div', { class: 't-title-m' }, sum.title), sum.description ? h('div', { class: 't-small muted' }, sum.description) : null, h('p', {}, sum.extract || ''),
            sum.content_urls?.desktop?.page ? btn('Read on Wikipedia', () => openUrl(sum.content_urls.desktop.page), 'outlined', 'external') : null) : null,
          titles.length > 1 ? h('div', { class: 'stack', style: { gap: '4px' } }, h('div', { class: 't-label muted' }, 'Other pages'), h('div', { class: 'row wrap' }, titles.slice(1).map(t => h('button', { class: 'chip sl', onClick: () => go(t, 'wiki') }, t)))) : null);
      }
    } catch (e) { if (!stale()) body.replaceChildren(e.offline ? offline() : none(e.message)); }
  }

  function drawBank() {
    const hits = q ? searchBank(q) : bankGroups();
    body.replaceChildren(
      q && !hits.length ? none(`Nothing in the word bank for “${q}”. Try “said”, “walked”, “angry” or “nervous”.`) : null,
      h('div', { class: 'stack', style: { gap: '8px' } }, hits.map((g, i) => h('details', { class: 'bank-group', open: q ? true : (i < 1) },
        h('summary', {}, g.title, h('span', { class: 'muted t-small' }, ` ${g.items.length}`)),
        h('div', { class: g.phrases ? 'stack' : 'row wrap', style: g.phrases ? { gap: '6px', padding: '4px 0 8px' } : { padding: '4px 0 8px' } },
          g.items.map(it => g.phrases ? h('button', { class: `phrase sl ${picked === it.word ? 'on' : ''}`, onClick: () => { pick(it.word); } }, it.word) : chipEl(it.word, it.note)))))));
  }

  function drawAi() {
    if (!aiReady()) { body.replaceChildren(h('div', { class: 'empty', style: { padding: '24px' } }, ic('ai'), h('p', {}, 'Connect an AI in Settings to get word suggestions that fit your sentence.'))); return; }
    const sent = textarea({ rows: 3, value: sentence, placeholder: 'The sentence the word goes in (optional)', 'aria-label': 'Sentence' });
    const out = h('div', { class: 'stack', style: { gap: '8px' } });
    const wantIn = input({ value: want, placeholder: 'What should it feel like? e.g. quieter, more menacing', 'aria-label': 'What you want', onInput: () => { want = wantIn.value; } });
    const run = async () => {
      const target = box.value.trim();
      if (!target) return toast('Type the word you want to replace above.');
      out.replaceChildren(loading());
      try {
        const r = await ask('words', { word: target, sentence: sent.value.trim(), want: wantIn.value.trim() });
        const items = parseWordLines(r.text);
        out.replaceChildren(items.length ? h('div', { class: 'row wrap word-cloud' }, items.map(x => chipEl(x.word, x.note))) : none('The AI did not return any words. Try again.'));
      } catch (e) { out.replaceChildren(none(e.message)); }
    };
    body.replaceChildren(h('p', { class: 't-small muted' }, 'Type the word in the box above. The AI picks alternatives that match your sentence, tense and tone.'), field('Sentence', sent), field('What you want', wantIn), btn('Suggest words', run, 'tonal', 'ai'), out);
  }

  const doSearch = debounce(() => { if (tab === 'bank') draw(); }, 200);
  box.addEventListener('input', () => { q = box.value.trim(); doSearch(); });
  draw();
  if (word) go(word, 'define');
  return { el: root, lookup: (w, t) => go(w, t), focus: () => box.focus() };
}

/** The panel in a sheet. */
export function wordsSheet(opts = {}) {
  const p = wordsPanel(opts);
  return sheet({ title: 'Words', cls: 'tall words-sheet', body: p.el });
}

/** Full page for the main menu. */
export function wordsView(go) {
  const root = h('div', { class: 'view' });
  let panel;
  const show = () => {
    panel = wordsPanel({});
    root.replaceChildren(h('div', { class: 'appbar' }, iconBtn('back', 'Back', () => go('library')), h('div', { class: 'title' }, 'Words', h('small', {}, 'Dictionary, thesaurus and wiki'))), h('div', { class: 'scroll words-page' }, h('div', { class: 'wide' }, panel.el)));
  };
  return { el: root, show };
}
