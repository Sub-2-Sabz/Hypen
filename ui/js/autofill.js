// Let the AI read a book and propose its details (synopsis, genres, tags, warnings, tense, point of view, titles).
// The proposal is always shown for review first. `parseDetails` and `excerpts` are pure and reusable.
import { h, ic, btn, sheet, toast, switchRow, fmt } from './lib.js';
import { S, touch } from './state.js';
import { ask, aiReady } from './ai.js';
import { GENRES, TAGS, WARNINGS } from './bookmeta.js';
import { chapterMarked } from './aictx.js';

const uniq = (a) => [...new Set(a)];
const pick = (list, allowed, max) => uniq((Array.isArray(list) ? list : []).map(x => String(x).trim()).map(x => allowed.find(a => a.toLowerCase() === x.toLowerCase()) || null).filter(Boolean)).slice(0, max);

/** Turn the model's reply into a clean proposal. Anything outside the allowed lists is dropped. */
export function parseDetails(text, allowed = { genres: GENRES, tags: TAGS, warnings: WARNINGS }) {
  const t = String(text || '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  let j; try { j = JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t); } catch { throw new Error('The AI did not return details I could read. Try again.'); }
  const tense = ['past', 'present'].includes(String(j.tense).toLowerCase()) ? String(j.tense).toLowerCase() : null;
  const pov = ['first', 'second', 'third'].includes(String(j.pov).toLowerCase().split(/\s|-/)[0]) ? String(j.pov).toLowerCase().split(/\s|-/)[0] : null;
  const out = {
    synopsis: String(j.synopsis || '').trim().slice(0, 1500),
    genres: pick(j.genres, allowed.genres, 4), tags: pick(j.tags, allowed.tags, 8), warnings: pick(j.warnings, allowed.warnings, 6),
    tense, pov, titles: (Array.isArray(j.titles) ? j.titles : []).map(x => String(x).trim()).filter(Boolean).slice(0, 4),
  };
  if (!out.synopsis && !out.genres.length && !out.tags.length) throw new Error('The AI had nothing to suggest. Write a little more and try again.');
  return out;
}

/** A spread of passages (start, middle, end) so the model sees the whole arc without reading every word. */
export function excerpts(book, budget = 9000) {
  const ch = book.chapters.filter(c => (c.text || '').trim().length > 40);
  const mk = new Map(ch.map(c => [c, chapterMarked(c)]));
  if (!ch.length) return '';
  const idx = uniq([0, Math.floor(ch.length / 2), ch.length - 1]).filter(i => i < ch.length);
  const per = Math.floor(budget / idx.length) - 60;
  return idx.map(i => { const c = ch[i], t = (mk.get(c) || c.text).trim(); return `[${c.title}]\n${i === ch.length - 1 && i > 0 ? t.slice(-per) : t.slice(0, per)}`; }).join('\n\n');
}

export const enoughText = (book) => book.chapters.reduce((n, c) => n + (c.words || 0), 0) >= 120;

/** Ask the model. `current` supplies the existing synopsis so it improves rather than replaces. */
export async function fetchDetails(book, current = {}) {
  if (!aiReady()) throw new Error('Add an AI key in Settings first.');
  if (!enoughText(book)) throw new Error('Write a little more first. The AI needs a few paragraphs to read.');
  const r = await ask('details', { _book: book.id, genres: GENRES.join(', '), tags: TAGS.join(', '), warnings: WARNINGS.join(', '), synopsis: current.synopsis ?? book.synopsis ?? '', earlier: excerpts(book) });
  return parseDetails(r.text);
}

/** Merge a proposal into a patch the caller applies. Lists are merged with yours, not replaced. */
export function buildPatch(p, pick_, cur) {
  const patch = {};
  if (pick_.synopsis && p.synopsis) patch.synopsis = p.synopsis;
  for (const k of ['genres', 'tags', 'warnings']) if (pick_[k] && p[k].length) patch[k] = uniq([...(cur[k] || []), ...p[k]]);
  if (pick_.style && (p.tense || p.pov)) patch.style = { ...(p.tense ? { tense: p.tense } : {}), ...(p.pov ? { pov: p.pov } : {}) };
  if (pick_.title) patch.title = pick_.title;
  return patch;
}

/** Review sheet: tick what to keep, then apply. `cur` is the draft or book the patch merges into. */
export function detailsReview(p, cur, onApply) {
  const on = { synopsis: !!p.synopsis, genres: true, tags: true, warnings: p.warnings.length > 0, style: !!(p.tense || p.pov), title: '' };
  const row = (key, label, sub, show) => show ? switchRow(label, sub, !!on[key], v => on[key] = v) : null;
  const titles = p.titles.length ? h('div', { class: 'stack', style: { padding: '4px 16px' } }, h('div', { class: 't-label muted' }, 'Title ideas (tap one to use it)'),
    h('div', { class: 'row wrap' }, p.titles.map(t => h('button', { class: 'chip sl', 'aria-pressed': 'false', onClick: (e) => { const b = e.currentTarget, v = b.getAttribute('aria-pressed') !== 'true'; b.parentNode.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', String(v)); on.title = v ? t : ''; } }, t)))) : null;
  const body = h('div', { class: 'stack', style: { gap: '4px', margin: '0 -16px' } },
    h('p', { class: 't-small muted', style: { padding: '0 16px 8px' } }, 'Here is what the AI read in your book. Nothing is saved until you apply it, and your own genres and tags stay.'),
    p.synopsis ? h('div', { class: 'review-syn' }, p.synopsis) : null,
    row('synopsis', 'Synopsis', `${p.synopsis.length} characters. Replaces the current one.`, !!p.synopsis),
    row('genres', 'Genres', p.genres.join(', '), p.genres.length),
    row('tags', 'Tags', p.tags.join(', '), p.tags.length),
    row('warnings', 'Content warnings', p.warnings.join(', '), p.warnings.length),
    row('style', 'Tense and point of view', [p.tense && `${p.tense} tense`, p.pov && `${p.pov} person`].filter(Boolean).join(', '), !!(p.tense || p.pov)),
    titles);
  return sheet({ title: 'Details from your book', cls: 'tall', body, actions: (close) => [btn('Cancel', close, 'text'), btn('Apply', () => { onApply(buildPatch(p, on, cur)); close(); toast('Details filled in.'); })] });
}

/** Whole flow for a book that is not open in a form: read, review, save. */
export async function autoFillBook(b, onDone) {
  try {
    toast('Reading your book…');
    const p = await fetchDetails(b);
    detailsReview(p, b, (patch) => {
      const { style, ...rest } = patch;
      Object.assign(b, rest);
      if (style) b.style = { ...(b.style || { tense: 'auto', pov: 'auto', dialect: 'auto', notes: '' }), ...style };
      touch(b); onDone?.();
    });
  } catch (e) { toast(e.message); }
}
