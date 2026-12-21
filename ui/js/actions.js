// Applies edits proposed by the AI (from the book chat or the brainstormer) to real chapters, with undo.
// Every apply takes a version-history snapshot first, so nothing is ever lost.
import { S, touch, snapshot, addChapter, newBook, removeBook, countWords, persist } from './state.js';
import { uid } from './lib.js';

// Characters the model and the manuscript may disagree about (curly vs straight quotes etc). Mapped 1:1 so offsets stay valid.
const canon = (s) => s.replace(/[\u2018\u2019\u201A\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u2033]/g, '"').replace(/[\u2013\u2014\u2212]/g, '-').replace(/[\u00A0\u2009\u202F]/g, ' ');
const BLOCKS = 'p,h1,h2,h3,h4,li,blockquote,td,div';
const textNodes = (el) => { const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n); return out; };
const leafBlocks = (root) => [...root.querySelectorAll(BLOCKS)].filter(b => !b.querySelector(BLOCKS));
export const paragraphsHtml = (text) => String(text).trim().split(/\n{2,}|\n/).map(t => t.trim()).filter(Boolean).map(t => { const p = document.createElement('p'); p.textContent = t; return p.outerHTML; }).join('') || '<p><br></p>';

/** Locate `find` inside one block of `root`. Returns {block, nodes, start, end} in text-node coordinates. */
function locate(root, find) {
  const needle = canon(find.replace(/\s+/g, ' ').trim());
  if (!needle) return null;
  const blocks = leafBlocks(root);
  if (!blocks.length) blocks.push(root);
  for (const block of blocks) {
    const nodes = textNodes(block);
    const raw = nodes.map(n => n.data).join('');
    const hay = canon(raw);
    let idx = hay.indexOf(needle);
    let len = needle.length;
    if (idx < 0) { // whitespace-insensitive retry
      const map = [], flat = [];
      for (let i = 0; i < hay.length; i++) { if (/\s/.test(hay[i])) { if (flat[flat.length - 1] === ' ') continue; flat.push(' '); } else flat.push(hay[i]); map.push(i); }
      const j = flat.join('').indexOf(needle);
      if (j < 0) continue;
      idx = map[j]; len = map[j + needle.length - 1] - idx + 1;
    }
    let pos = 0, s = null, e = null;
    for (const n of nodes) {
      const a = pos, b = pos + n.data.length;
      if (!s && idx < b) s = { n, o: idx - a };
      if (s && idx + len <= b) { e = { n, o: idx + len - a }; break; }
      pos = b;
    }
    if (s && e) return { block, nodes, s, e };
  }
  return null;
}

function replaceRange(loc, text) {
  const { s, e } = loc;
  if (s.n === e.n) { s.n.data = s.n.data.slice(0, s.o) + text + s.n.data.slice(e.o); return; }
  const nodes = loc.nodes, i = nodes.indexOf(s.n), j = nodes.indexOf(e.n);
  s.n.data = s.n.data.slice(0, s.o) + text;
  for (let k = i + 1; k < j; k++) nodes[k].data = '';
  e.n.data = e.n.data.slice(e.o);
}

const plainOf = (root) => leafBlocks(root).map(b => b.textContent).join('\n');

/** Find a book by the title the AI used. Falls back to the open book. */
export function findBook(ref) {
  const q = String(ref || '').trim().toLowerCase();
  if (!q) return S.book || null;
  return S.books.find(b => b.title.toLowerCase() === q) || S.books.find(b => b.title.toLowerCase().includes(q) || q.includes(b.title.toLowerCase())) || null;
}
/** Find a chapter by title, "Chapter 3", or number. */
export function findChapter(book, ref) {
  if (!book) return null;
  const q = String(ref ?? '').trim().toLowerCase();
  if (!q) return book.chapters.find(c => c.id === S.chapterId) || book.chapters[0];
  const exact = book.chapters.find(c => c.title.trim().toLowerCase() === q);
  if (exact) return exact;
  const n = /(?:chapter|ch\.?|#)?\s*(\d{1,3})\b/.exec(q);
  const byTitleNum = n && book.chapters.find(c => new RegExp(`\\b${+n[1]}\\b`).test(c.title));
  if (byTitleNum) return byTitleNum;
  if (n && book.chapters[+n[1] - 1]) return book.chapters[+n[1] - 1];
  return book.chapters.find(c => c.title.toLowerCase().includes(q) || q.includes(c.title.toLowerCase())) || null;
}

/** Short human description of an action for the review card. */
export function describe(a) {
  const book = findBook(a.book), ch = book && findChapter(book, a.chapter);
  const where = ch ? ch.title : (a.chapter || 'current chapter');
  switch (a.type) {
    case 'replace': return { icon: 'edit', title: `Edit in ${where}`, before: a.find, after: a.with, why: a.why };
    case 'insert_after': return { icon: 'add', title: `Add text in ${where}`, before: a.find ? `after “${String(a.find).slice(0, 80)}”` : '', after: a.text, why: a.why };
    case 'append': return { icon: 'add', title: `Add to the end of ${where}`, after: a.text, why: a.why };
    case 'new_chapter': return { icon: 'add', title: `New chapter: ${a.title || 'Untitled'}`, after: a.text, why: a.why };
    case 'details': return { icon: 'book', title: 'Update book details', after: [a.synopsis && `Synopsis: ${a.synopsis}`, a.genres?.length && `Genres: ${a.genres.join(', ')}`, a.tense && `Tense: ${a.tense}`, a.pov && `Point of view: ${a.pov}`].filter(Boolean).join('\n'), why: a.why };
    case 'new_book': return { icon: 'book', title: `New book: ${a.title || 'Untitled'}`, after: [a.synopsis, a.chapters?.length && `${a.chapters.length} planned chapters: ${a.chapters.map(c => c.title).join(', ')}`].filter(Boolean).join('\n'), why: a.why };
    default: return { icon: 'edit', title: `Unknown change (${a.type})`, after: '' };
  }
}

const snap = (book) => snapshot(book, 'Before AI edit');

/**
 * Apply one action. `ctx.flush()` must write the open editor back to its chapter first;
 * `ctx.reload()` refreshes the open editor afterwards.
 * Returns {ok, msg, undo()}.
 */
export function applyAction(a, ctx = {}) {
  try { ctx.flush?.(); } catch { /* editor not open */ }
  const fail = (msg) => ({ ok: false, msg });
  const done = (msg, undo) => { persist.flush?.(); ctx.reload?.(); return { ok: true, msg, undo: () => { undo(); touchAll(); ctx.reload?.(); } }; };
  const touchAll = () => { for (const b of S.books) persist(b); };

  if (a.type === 'new_book') {
    const nb = newBook(String(a.title || 'Untitled novel').slice(0, 120), a.author || S.settings.author);
    if (a.synopsis) nb.synopsis = String(a.synopsis).slice(0, 4000);
    if (Array.isArray(a.genres)) nb.genres = a.genres.map(String).slice(0, 8);
    if (['past', 'present'].includes(a.tense)) nb.style.tense = a.tense;
    if (['first', 'second', 'third'].includes(a.pov)) nb.style.pov = a.pov;
    const chs = Array.isArray(a.chapters) ? a.chapters.slice(0, 60) : [];
    chs.forEach((c, i) => {
      const ch = i === 0 ? nb.chapters[0] : addChapter(nb, String(c.title || `Chapter ${i + 1}`));
      ch.title = String(c.title || `Chapter ${i + 1}`).slice(0, 120);
      ch.notes = String(c.summary || '').slice(0, 2000);
      nb.plan.beats.push({ id: uid(), title: ch.title, text: ch.notes });
    });
    persist.flush(nb);
    return done(`Created “${nb.title}”.`, () => { removeBook(nb.id); });
  }

  const book = findBook(a.book);
  if (!book) return fail(`I couldn’t find the book “${a.book || ''}”.`);
  snap(book);

  if (a.type === 'details') {
    const before = { synopsis: book.synopsis, genres: [...(book.genres || [])], style: { ...book.style } };
    if (a.synopsis) book.synopsis = String(a.synopsis).slice(0, 4000);
    if (Array.isArray(a.genres) && a.genres.length) book.genres = a.genres.map(String).slice(0, 8);
    book.style ||= { tense: 'auto', pov: 'auto', dialect: 'auto', notes: '' };
    if (['past', 'present'].includes(a.tense)) book.style.tense = a.tense;
    if (['first', 'second', 'third'].includes(a.pov)) book.style.pov = a.pov;
    touch(book);
    return done('Book details updated.', () => { Object.assign(book, { synopsis: before.synopsis, genres: before.genres, style: before.style }); touch(book); });
  }

  if (a.type === 'new_chapter') {
    const after = a.after ? findChapter(book, a.after) : book.chapters[book.chapters.length - 1];
    const ch = addChapter(book, String(a.title || '').slice(0, 120) || undefined, after?.id);
    ch.html = paragraphsHtml(a.text || ''); ch.text = a.text ? String(a.text) : ''; ch.words = countWords(ch.text);
    touch(book);
    return done(`Added “${ch.title}”.`, () => { book.chapters = book.chapters.filter(c => c.id !== ch.id); if (!book.chapters.length) book.chapters.push(addChapter(book, 'Chapter 1')); if (S.chapterId === ch.id) S.chapterId = book.chapters[0].id; touch(book); });
  }

  const ch = findChapter(book, a.chapter);
  if (!ch) return fail(`I couldn’t find the chapter “${a.chapter || ''}”.`);
  const prev = { html: ch.html, text: ch.text, words: ch.words };
  const root = document.createElement('div');
  root.innerHTML = ch.html || '<p><br></p>';
  const finish = (msg) => {
    ch.html = root.innerHTML; ch.text = plainOf(root); ch.words = countWords(ch.text);
    touch(book);
    return done(msg, () => { Object.assign(ch, prev); touch(book); });
  };

  if (a.type === 'append') {
    if (!a.text) return fail('There was no text to add.');
    root.querySelectorAll('p').forEach(p => { if (!p.textContent.trim() && !p.querySelector('img')) p.remove(); });
    root.insertAdjacentHTML('beforeend', paragraphsHtml(a.text));
    return finish(`Added to “${ch.title}”.`);
  }
  if (a.type === 'replace' || a.type === 'insert_after') {
    if (!a.find) return fail('The change did not say where it goes.');
    const loc = locate(root, String(a.find));
    if (!loc) return fail(`That passage isn’t in “${ch.title}” any more, so nothing was changed.`);
    if (a.type === 'replace') {
      replaceRange(loc, String(a.with ?? '').replace(/\s*\n+\s*/g, ' '));
      return finish(`Edited “${ch.title}”.`);
    }
    if (!a.text) return fail('There was no text to add.');
    loc.block.insertAdjacentHTML('afterend', paragraphsHtml(a.text));
    return finish(`Added text to “${ch.title}”.`);
  }
  return fail(`I don’t know how to apply “${a.type}”.`);
}
