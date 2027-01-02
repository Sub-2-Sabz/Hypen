// App state, persistence and book operations.
import { kvGet, kvSet, kvAll, kvDel } from './store.js';
import { uid, today, debounce } from './lib.js';
import { DEFAULT_SNIPPETS } from './snippets.js';

export const DEFAULTS = {
  theme: 'system', paper: 'match', fontSize: 19, lineHeight: 1.75, pageWidth: 760, indent: false,
  font: 'Book serif', paraGap: 0.7, letterSpacing: 0, tone: 'auto', justify: false, hyphens: false,
  autocorrect: { smart_quotes: true, dashes: true, ellipsis: true, capitalize: true, typos: true, spacing: true, grammar: true, aggressive: false },
  spell: true, style: true,
  learn: { never: [], fixes: {}, hits: {} }, snippets: DEFAULT_SNIPPETS, tapFix: true,
  ai: { preset: '', provider: 'openai', key: '', model: '', base_url: '', live: true, check: true, ghost: true, autofix: true, delay: 1500, fetched: {}, edit: 'ask' },
  recap: { seen: 0 },
  update: { repo: '', token: '', auto: true, last: 0 },
  persona: { name: '', about: '', tone: 'balanced', length: 'normal', initiative: 'ask', dialect: 'auto', rating: 'any', notes: '' },
  home: { hideTips: false },
  look: { accent: 'mono', hue: 210, sat: 55, amoled: false, tint: true, radius: 'standard', uiFont: 'System', motion: 'gentle', haptics: false },
  dict: [], author: '', dailyGoal: 500, collabName: '', relayUrl: '', p2p: { mode: 'default', ice: '' }, focus: 'off', typewriter: false, seenVersion: '',
};

export const countWords = (t) => t.split(/[\s\u2014]+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;

/** Lifetime usage numbers that can't be rebuilt from the books themselves. */
function freshStats() { return { v: 1, since: Date.now(), ai: { total: 0, asked: 0, auto: 0, byBook: {}, byTask: {}, byDay: {} }, hours: Array(24).fill(0), sprints: { count: 0, words: 0, minutes: 0, best: 0 }, names: {} }; }
export const MANUAL_TASKS = new Set(['chat', 'brainstorm', 'rewrite', 'words', 'details', 'visualize', 'likeness', 'charchat', 'cast']);

export const S = { settings: structuredClone(DEFAULTS), books: [], book: null, chapterId: null, view: 'library', brainstorm: { messages: [], focus: null }, stats: freshStats() };
export const bus = new EventTarget();
export const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
export const on = (n, f) => bus.addEventListener(n, e => f(e.detail));

const merge = (base, extra) => {
  const out = Array.isArray(base) ? [...(extra ?? base)] : { ...base };
  if (!Array.isArray(base)) for (const k of Object.keys(extra || {})) out[k] = (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) ? merge(base[k], extra[k]) : extra[k];
  return out;
};

export async function loadAll() {
  S.settings = merge(DEFAULTS, await kvGet('settings'));
  // 1.3: the old default ("full") felt too busy, so it becomes "gentle" once. Choosing Lively again sticks.
  if (S.settings.look && S.settings.look.motionV !== 2) { if (S.settings.look.motion === 'full') S.settings.look.motion = 'gentle'; S.settings.look.motionV = 2; }
  S.books = (await kvAll('book:')).sort((a, b) => b.updated - a.updated);
  S.brainstorm = { messages: [], focus: null, ...(await kvGet('brainstorm') || {}) };
  S.stats = { ...freshStats(), ...(await kvGet('stats') || {}) };
  S.stats.ai = { ...freshStats().ai, ...S.stats.ai }; S.stats.sprints = { ...freshStats().sprints, ...S.stats.sprints };
  if (!Array.isArray(S.stats.hours) || S.stats.hours.length !== 24) S.stats.hours = Array(24).fill(0);
  for (const b of S.books) b.style ||= { tense: 'auto', pov: 'auto', dialect: 'auto', notes: '' };
}
export const saveSettings = debounce(() => { kvSet('settings', S.settings); emit('settings'); }, 200);

export const newChapter = (title = 'Untitled chapter') => ({ id: uid(), title, html: '<p><br></p>', text: '', words: 0, notes: '' });
export function newBook(title, author) {
  const b = { id: uid(), title: title || 'Untitled novel', author: author || S.settings.author || '', created: Date.now(), updated: Date.now(),
    chapters: [newChapter('Chapter 1')], style: { tense: 'auto', pov: 'auto', dialect: 'auto', notes: '' }, bible: { cast: [], places: [], lore: '' }, plan: { tasks: [], beats: [], goal: { total: 80000 } }, log: {}, versions: [] };
  S.books.unshift(b);
  persist.flush(b);
  return b;
}
export const persist = debounce((b = S.book) => { if (b) kvSet('book:' + b.id, b); }, 600);
export function touch(b = S.book) { b.updated = Date.now(); persist(b); emit('book'); }
export async function removeBook(id) { S.books = S.books.filter(b => b.id !== id); await kvDel('book:' + id); if (S.book?.id === id) S.book = null; emit('book'); }

export const bookWords = (b) => b.chapters.reduce((n, c) => n + (c.words || 0), 0);
export const chapter = (b = S.book, id = S.chapterId) => b?.chapters.find(c => c.id === id) || b?.chapters[0];

export function openBook(id) {
  S.book = S.books.find(b => b.id === id);
  S.book.versions ||= [];
  S.chapterId = S.book.chapters[0]?.id;
  const total = bookWords(S.book);
  S.book.log[today()] ||= { start: total, end: total };
  emit('book');
}
export const saveStats = debounce(() => kvSet('stats', S.stats), 800);
export function logWords(b = S.book) {
  const total = bookWords(b);
  const d = (b.log[today()] ||= { start: total, end: total });
  const delta = total - d.end;
  // typing (not a paste or import) counts towards the time-of-day chart
  if (delta > 0 && delta < 400) { S.stats.hours[new Date().getHours()] += delta; saveStats(); }
  d.end = total;
}
/** Count one AI call against a book (or the library) and a task. */
export function trackAi(task, bookId) {
  const a = S.stats.ai, id = bookId || '_library', day = today();
  const manual = MANUAL_TASKS.has(task);
  a.total++; manual ? a.asked++ : a.auto++;
  const b = (a.byBook[id] ||= { asked: 0, auto: 0 });
  manual ? b.asked++ : b.auto++;
  a.byTask[task] = (a.byTask[task] || 0) + 1;
  a.byDay[day] = (a.byDay[day] || 0) + 1;
  const book = S.books.find(x => x.id === id); if (book) S.stats.names[id] = book.title;
  saveStats();
}
export const writtenToday = (b = S.book) => { const d = b.log[today()]; return d ? Math.max(0, d.end - d.start) : 0; };
export function streak(b = S.book) {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    const e = b.log[d];
    if (e && e.end - e.start > 0) n++; else if (i > 0) break;
  }
  return n;
}

export function addChapter(b, title, afterId) {
  const c = newChapter(title || `Chapter ${b.chapters.length + 1}`);
  const i = b.chapters.findIndex(x => x.id === afterId);
  b.chapters.splice(i < 0 ? b.chapters.length : i + 1, 0, c);
  touch(b);
  return c;
}
export function moveChapter(b, id, dir) {
  const i = b.chapters.findIndex(c => c.id === id), j = i + dir;
  if (j < 0 || j >= b.chapters.length) return;
  [b.chapters[i], b.chapters[j]] = [b.chapters[j], b.chapters[i]];
  touch(b);
}
export function deleteChapter(b, id) {
  if (b.chapters.length < 2) return false;
  const i = b.chapters.findIndex(c => c.id === id);
  b.chapters.splice(i, 1);
  if (S.chapterId === id) S.chapterId = b.chapters[Math.max(0, i - 1)].id;
  touch(b);
  return true;
}

/** Autocorrect options as the core wants them: the switches plus what the writer has taught it. */
export const acOpts = () => ({ ...S.settings.autocorrect, learned: S.settings.learn?.fixes || {} });

/** Names the spell checker must never flag: characters, places, the book's own title. */
export function knownWords(b = S.book) {
  const words = new Set([...S.settings.dict, ...(S.settings.learn?.never || [])]);
  const add = (s) => String(s || '').split(/[^\p{L}'’]+/u).filter(w => w.length > 1).forEach(w => words.add(w.toLowerCase()));
  if (b) {
    b.bible.cast.forEach(c => { add(c.name); add(c.aliases); });
    b.bible.places.forEach(p => add(p.name));
    add(b.title); add(b.author);
  }
  return [...words];
}

/** Plain-text story bible for the AI. */
export function bibleText(b = S.book) {
  if (!b) return '';
  const cast = b.bible.cast.map(c => `- ${c.name}${c.role ? ` (${c.role})` : ''}: ${[c.age && 'age ' + c.age, c.eyes && c.eyes + ' eyes', c.hair && c.hair + ' hair', c.status && 'status ' + c.status, c.notes].filter(Boolean).join('; ')}`);
  const places = b.bible.places.map(p => `- ${p.name}: ${p.notes || ''}`);
  return [b.bible.cast.length && 'Characters:\n' + cast.join('\n'), places.length && 'Places:\n' + places.join('\n'), b.bible.lore && 'World rules:\n' + b.bible.lore].filter(Boolean).join('\n\n');
}
export const outlineText = (b = S.book) => b.plan.beats.map((x, i) => `${i + 1}. ${x.title}${x.text ? ': ' + x.text : ''}`).join('\n');

/** Version history: a snapshot of every chapter, kept small. */
export function snapshot(b = S.book, label = 'Manual save') {
  b.versions.unshift({ id: uid(), at: Date.now(), label, chapters: b.chapters.map(c => ({ id: c.id, title: c.title, html: c.html, words: c.words })) });
  b.versions = b.versions.slice(0, 15);
  touch(b);
}
