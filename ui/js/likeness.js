// "Who do they look like?": AI suggestions plus free search, with photos. And the build screen shown while
// the AI writes a character sheet from the chosen references.
import { h, ic, btn, sheet, toast, textarea, input, debounce } from './lib.js';
import { ask, aiReady } from './ai.js';
import { searchRefs, resolveLikeness } from './refs.js';
import { parseLoose, normalizeSheet, mergeSheet } from './castdata.js';
import { captions, still } from './charfx.js';
import { pushBack } from './back.js';
import { S } from './state.js';
import { isData } from './imgs.js';

/** A photo card. `why` is the AI's one-line reason, `selected` draws a ring that animates on. */
export function refCard(r, { selected = false, why = '', onToggle, i = 0 } = {}) {
  const el = h('button', { class: 'ref-card sl' + (selected ? ' on' : ''), style: { '--i': i, '--rot': ((i * 37) % 9 - 4) * 0.7 + 'deg' }, 'aria-pressed': String(selected), onClick: () => { const on = el.classList.toggle('on'); el.setAttribute('aria-pressed', String(on)); if (onToggle?.(on) === false) { el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); } } },
    h('span', { class: 'rc-photo' }, h('img', { src: r.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onError: (e) => e.target.closest('.ref-card')?.classList.add('broken') }),
      h('span', { class: 'rc-ring', html: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5"/><path d="M7 12.5l3.2 3.2L17 9"/></svg>' })),
    h('span', { class: 'rc-name' }, r.name), h('span', { class: 'rc-from' }, r.from || r.source), why ? h('span', { class: 'rc-why' }, why) : null);
  return el;
}

const skeletons = (n) => Array.from({ length: n }, (_, i) => h('div', { class: 'ref-card skel', style: { '--i': i } }, h('span', { class: 'rc-photo' }), h('span', { class: 'rc-name' }), h('span', { class: 'rc-from' })));

/**
 * Pick up to `max` references. `description` and `images` feed the AI suggestions; the search box finds anyone by name.
 * onDone(refs) gets the chosen references (the picked ones first, in the order chosen).
 */
export function likenessSheet({ description = '', wishes = '', images = [], picked = [], max = 4, onDone, bookId }) {
  const chosen = new Map(picked.map(r => [r.id, r]));
  let runId = 0;
  const desc = textarea({ rows: 2, placeholder: 'Describe them, or name someone they are like', value: description });
  desc.value = description;
  const grid = h('div', { class: 'ref-grid' }), found = h('div', { class: 'ref-grid' }), note = h('p', { class: 't-small muted' });
  const missRow = h('div', { class: 'row wrap' });
  const count = h('span', {}, '');
  const useBtn = btn('Use these', () => { const list = [...chosen.values()]; close(); onDone?.(list); });
  const syncCount = () => { count.textContent = chosen.size ? `${chosen.size} chosen` : ''; useBtn.disabled = !chosen.size; };
  const toggle = (r) => (on) => { if (on) { if (chosen.size >= max) { toast(`Pick up to ${max}.`); return false; } chosen.set(r.id, r); } else chosen.delete(r.id); syncCount(); };
  const render = (into, items, startAt = 0) => into.replaceChildren(...items.map((x, i) => refCard(x.hit || x, { selected: chosen.has((x.hit || x).id), why: x.why, i: i + startAt, onToggle: toggle(x.hit || x) })));

  async function suggest() {
    if (!aiReady()) { note.textContent = 'Add an AI key in Settings to get suggestions. You can still search by name below.'; return; }
    const text = desc.value.trim();
    if (text.length < 4 && !images.length) { note.textContent = 'Write a few words about them first, or search by name below.'; return; }
    const id = ++runId;
    note.textContent = 'Thinking about who they bring to mind…'; grid.replaceChildren(...skeletons(6)); missRow.replaceChildren();
    try {
      const r = await ask('likeness', { description: text, wishes, images, _book: bookId });
      if (id !== runId) return;
      const cands = parseLoose(r.text, '[').filter(c => c && c.name).slice(0, 6).map(c => ({ name: String(c.name), from: String(c.from || ''), kind: c.kind === 'real' ? 'real' : 'fictional', why: String(c.why || '').slice(0, 100) }));
      const withPhotos = await resolveLikeness(cands);
      if (id !== runId) return;
      const hits = withPhotos.filter(x => x.hit).map(x => ({ ...x, id: x.hit.id }));
      const misses = withPhotos.filter(x => !x.hit);
      render(grid, hits);
      note.textContent = hits.length ? 'Tap the ones you like. Search below for anyone else.' : 'The AI had ideas, but no photos were found. Check your connection, or search by name below.';
      missRow.replaceChildren(...misses.map(m => h('button', { class: 'chip sl', onClick: () => { search.value = m.name; runSearch(); } }, ic('search'), `${m.name}${m.from ? ` (${m.from})` : ''}`)));
    } catch (e) { if (id === runId) { grid.replaceChildren(); note.textContent = e.message; } }
  }

  const search = input({ type: 'search', placeholder: 'Search any character or person', 'aria-label': 'Search', enterkeyhint: 'search' });
  const status = h('p', { class: 't-small muted' });
  let sid = 0;
  async function runSearch() {
    const q = search.value.trim(), id = ++sid;
    if (q.length < 2) { found.replaceChildren(); status.textContent = ''; return; }
    status.textContent = 'Searching…'; found.replaceChildren(...skeletons(4));
    const { results, failed } = await searchRefs(q);
    if (id !== sid) return;
    render(found, results, 0);
    status.textContent = results.length ? '' : failed.length ? 'Could not reach the photo sites. Check your connection and try again.' : `No photos found for “${q}”. Try the full name or the series.`;
  }
  search.addEventListener('input', debounce(runSearch, 450));
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(); });

  const body = h('div', { class: 'stack', style: { gap: '14px' } },
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Who do they look like?'), desc, btn(aiReady() ? 'Suggest from this' : 'Suggest (needs AI key)', suggest, 'tonal', 'ai'), note, grid, missRow),
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Or search by name'), search, status, found));
  syncCount();
  const s = sheet({ title: 'Pick references', cls: 'tall', body, actions: (c) => [h('span', { class: 'muted t-small', style: { marginRight: 'auto' } }, count), btn('Cancel', c, 'text'), useBtn] });
  const close = s.close;
  if ((description.trim().length > 8 || images.length) && aiReady()) setTimeout(suggest, 250);
  return s;
}

/**
 * Ask the AI to write the character sheet, with a building screen on top.
 * Resolves with {sheet} or rejects. The caller stores the result.
 */
export function buildSheet({ c, refs, wishes, images = [], seen = '', photo }) {
  const stages = ['Reading the references…', 'Sketching the face and build…', 'Choosing clothes and details…', 'Finding their voice…', 'Working out what they fear…', 'Writing the sheet…'];
  const cap = h('div', { class: 'bo-cap' }), cancel = btn('Cancel', () => stop(), 'text');
  const pic = photo || refs[0]?.image || images[0] || '';
  const ov = h('div', { class: 'build-overlay', role: 'dialog', 'aria-label': 'Building the character sheet' },
    h('div', { class: 'bo-stage' }, pic ? h('img', { src: pic, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'bo-mono' }, c.name?.[0] || '?'),
      h('i', { class: 'bo-scan' }), ...['tl', 'tr', 'bl', 'br'].map(k => h('i', { class: 'bo-corner ' + k }))),
    h('div', { class: 'bo-name' }, c.name), cap, h('div', { class: 'bo-dots' }, h('i'), h('i'), h('i')), cancel);
  document.body.append(ov);
  const stopCaps = captions(cap, stages, 1500), unback = pushBack(() => stop());
  let cancelled = false;
  function stop() { cancelled = true; cleanup(); }
  function cleanup(ok) { stopCaps(); unback(); ov.classList.add(ok ? 'done' : 'leaving'); setTimeout(() => ov.remove(), ok ? 650 : 260); }
  return {
    run: async () => {
      try {
        const r = await ask('visualize', { name: c.name, ref_name: refs.map(x => x.from ? `${x.name} (${x.from})` : x.name).join('; '), ref_blurb: refs.map(x => x.blurb).filter(Boolean).join(' / '), wishes, seen, sheet: JSON.stringify(c.sheet || {}), images, _book: S.book?.id });
        if (cancelled) throw new Error('cancelled');
        const fresh = normalizeSheet(parseLoose(r.text));
        cleanup(true);
        return { sheet: mergeSheet(c.sheet, fresh), fresh };
      } catch (e) { if (!cancelled) cleanup(false); throw e; }
    },
    cancel: stop,
  };
}

/** Sentences of the manuscript that mention a character, as plain text for the AI. */
export function mentions(book, name, max = 1600) {
  const out = []; const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
  for (const ch of book.chapters) for (const sen of String(ch.text || '').replace(/\s+/g, ' ').split(/(?<=[.!?…”"])\s+/)) if (re.test(sen)) { out.push(sen.trim()); if (out.join(' ').length > max) return out.join(' ').slice(0, max); }
  return out.join(' ');
}

export { isData, still };
