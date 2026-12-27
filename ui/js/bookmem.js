// Book memory: lets the AI see EVERY chapter, not only the open one.
//  - each chapter gets a short summary (written by the AI when it can, extracted offline otherwise), cached with the chapter;
//  - every AI call gets those summaries, plus the passages from other chapters that look most relevant to what is being written.
import { S, persist, bookWords } from './state.js';
import { chapterMarked } from './aictx.js';
import { ask, aiReady } from './ai.js';
import { stripMarks } from './thoughts.js';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sentences = (t) => clean(t).match(/[^.!?…]+[.!?…]+["”’)]*|[^.!?…]+$/g)?.map(x => x.trim()).filter(x => x.length > 3) || [];

/** Cheap fingerprint of a chapter's text (changes when the writing changes). */
export function hashOf(c) {
  const t = c.html || c.text || '';
  let h = 2166136261 ^ t.length;
  const step = Math.max(1, Math.floor(t.length / 4000));
  for (let i = 0; i < t.length; i += step) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ':' + t.length;
}

/** Offline summary: opening, the sentence with the most names and numbers, and the ending. */
export function offlineDigest(text, max = 360) {
  const s = sentences(stripMarks(text));
  if (!s.length) return '';
  if (s.join(' ').length <= max) return s.join(' ');
  const score = (x) => (x.match(/\b[A-Z][a-z]{2,}/g) || []).length * 2 + (x.match(/\d/g) || []).length + (/["“”]/.test(x) ? -1 : 0) + Math.min(x.length, 160) / 80;
  const mid = s.slice(1, -1).map((x, i) => [score(x), i, x]).sort((a, b) => b[0] - a[0])[0];
  const picks = [s[0], mid?.[2], s[s.length - 1]].filter(Boolean);
  let out = [...new Set(picks)].join(' ');
  if (out.length > max) out = out.slice(0, max - 1).replace(/\s\S*$/, '') + '…';
  return out;
}

const DIGESTS = new WeakMap();
const digestOf = (c) => { const h = hashOf(c), hit = DIGESTS.get(c); if (hit?.h === h) return hit.t; const t = offlineDigest(chapterMarked(c)); DIGESTS.set(c, { h, t }); return t; };

/** One entry per chapter: { i, title, words, summary, ai }. */
export function memoryOf(book = S.book) {
  return (book?.chapters || []).map((c, i) => {
    const fresh = c.mem && c.mem.h === hashOf(c);
    return { i, id: c.id, title: c.title, words: c.words || 0, ai: !!fresh, stale: !fresh && !!c.mem, summary: c.mem?.t || digestOf(c) };
  });
}

/** The story so far as text, within `budget` characters. Newest chapters keep the most detail. */
export function memoryText(book = S.book, { budget = 6000, skipEmpty = true } = {}) {
  const m = memoryOf(book).filter(x => !skipEmpty || x.summary);
  if (!m.length) return '';
  const per = Math.max(120, Math.floor(budget / m.length));
  const lines = m.map((x, n) => {
    const room = n >= m.length - 3 ? Math.min(per * 2, 700) : per;
    const t = x.summary.length > room ? x.summary.slice(0, room - 1).replace(/\s\S*$/, '') + '…' : x.summary;
    return `Chapter ${x.i + 1}, "${x.title}": ${t}`;
  });
  let out = lines.join('\n');
  while (out.length > budget && lines.length > 3) { lines.splice(Math.floor(lines.length / 3), 1); out = lines.join('\n'); }
  return out.slice(0, budget);
}

const STOP = new Set('about above after again against all also always and any are because been before being below between both but came can could did does doing down during each few for from further had has have having her here hers herself him himself his how into its itself just like made make many more most much must myselfnor not now off once only other our ours out over own said same she should some such than that the their theirs them then there these they this those through too under until very was way were what when where which while who whom why will with would you your yours'.split(' '));
const words = (t) => (String(t).toLowerCase().match(/[a-zà-ÿ'’-]{3,}/g) || []).map(w => w.replace(/['’]s$/, '')).filter(w => w.length > 2 && !STOP.has(w));

/** Passages from OTHER chapters that share rare words and names with `query` (BM25-style). */
export function relatedPassages(book = S.book, currentId = S.chapterId, query = '', { k = 4, chars = 420 } = {}) {
  const qw = [...new Set(words(stripMarks(query).slice(-2500)))];
  if (qw.length < 3 || !book) return '';
  const paras = [];
  book.chapters.forEach((c, ci) => {
    if (c.id === currentId) return;
    for (const p of chapterMarked(c).split(/\n+/)) { const t = p.trim(); if (t.length > 60) paras.push({ ci, t, w: words(t) }); }
  });
  if (!paras.length) return '';
  const df = new Map();
  for (const p of paras) for (const w of new Set(p.w)) df.set(w, (df.get(w) || 0) + 1);
  const N = paras.length, qs = new Set(qw);
  const scored = paras.map(p => {
    let s = 0; const seen = new Set();
    for (const w of p.w) if (qs.has(w) && !seen.has(w)) { seen.add(w); s += Math.log(1 + N / (df.get(w) || 1)); }
    return { p, s: s / Math.sqrt(1 + p.w.length / 40), n: seen.size };
  }).filter(x => x.n >= 2 && x.s > 1.5).sort((a, b) => b.s - a.s);
  const out = [], used = new Map();
  for (const x of scored) {
    if ((used.get(x.p.ci) || 0) >= 2) continue;
    used.set(x.p.ci, (used.get(x.p.ci) || 0) + 1);
    const t = x.p.t.length > chars ? x.p.t.slice(0, chars - 1).replace(/\s\S*$/, '') + '…' : x.p.t;
    out.push(`[Chapter ${x.p.ci + 1}, "${book.chapters[x.p.ci].title}"] ${t}`);
    if (out.length >= k) break;
  }
  return out.join('\n');
}

/** What an AI call gets, by weight: live tasks stay small and cheap, careful tasks see more. */
export function memoryFor(kind, query, book = S.book) {
  if (!book || S.settings.ai.memory === false) return {};
  const full = kind === 'full';
  return {
    memory: memoryText(book, { budget: full ? 7000 : 2200 }),
    related: relatedPassages(book, S.chapterId, query, full ? { k: 5, chars: 480 } : { k: 2, chars: 320 }),
  };
}

// ---- keeping the summaries fresh
let running = false;
export const memoryStatus = (book = S.book) => {
  const m = memoryOf(book).filter(x => x.words >= 120);
  return { total: m.length, done: m.filter(x => x.ai).length, stale: m.filter(x => !x.ai).length };
};

/** Summarise every chapter whose text changed since its summary was written. Safe to call often. */
export async function refreshMemory({ book = S.book, force = false, onProgress } = {}) {
  if (running || !book || !aiReady() || S.settings.ai.memory === false) return 0;
  running = true; let n = 0;
  try {
    const todo = book.chapters.filter(c => (c.words || 0) >= 120 && (force || !c.mem || c.mem.h !== hashOf(c)));
    for (const c of todo) {
      if (c.id === S.chapterId && !force && Date.now() - (S.lastTyped || 0) < 20000) continue; // still being written
      const t = chapterMarked(c);
      const text = t.length > 13000 ? t.slice(0, 9000) + '\n[…]\n' + t.slice(-4000) : t;
      try {
        const r = await ask('summarize', { title: c.title, text, _silent: true, memory: '', related: '' });
        const sum = clean(stripMarks(r.text)).slice(0, 900);
        if (sum) { c.mem = { h: hashOf(c), t: sum, at: Date.now() }; n++; persist(book); onProgress?.(memoryStatus(book)); }
      } catch (e) { if (/key|quota|limit|auth/i.test(e.message)) break; }
    }
  } finally { running = false; }
  return n;
}
let timer;
/** Refresh in the background a little after the writer pauses. */
export const refreshMemorySoon = (ms = 6000) => { clearTimeout(timer); timer = setTimeout(() => refreshMemory().catch(() => {}), ms); };
