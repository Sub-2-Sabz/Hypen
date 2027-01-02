// Writing insights for one chapter of plain text. Pure functions, no DOM.

const STOP = new Set('the a an and or but if so of to in on at by for with from as is it its was were be been are am i you he she they we me him her them us my your his their our this that these those there here not no yes do did does had has have would could should will can just then than too very also into out up down over about after before again once all any each some more most other such only own same'.split(' '));
const FILTER = ['saw', 'heard', 'felt', 'noticed', 'realized', 'realised', 'wondered', 'seemed', 'watched', 'knew', 'thought', 'decided', 'began', 'started', 'suddenly'];
const SPEECH = /[“"]([^”"]{1,400})[”"]/g;

export const words = (t) => t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
export const sentences = (t) => t.replace(/\s+/g, ' ').split(/(?<=[.!?…])["”’)]*\s+(?=[“"‘(]?[\p{Lu}\p{N}])/u).map(s => s.trim()).filter(s => words(s).length);

/** Rough English syllable count, good enough for reading-ease scores. */
export function syllables(w) {
  w = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/eau/g, 'o').replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}

/** Flesch reading ease (higher is easier) and a plain label. */
export function readability(text) {
  const ws = words(text), ss = sentences(text);
  if (ws.length < 30 || !ss.length) return null;
  const syl = ws.reduce((n, w) => n + syllables(w), 0);
  const score = 206.835 - 1.015 * (ws.length / ss.length) - 84.6 * (syl / ws.length);
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const label = s >= 80 ? 'Very easy' : s >= 70 ? 'Easy' : s >= 60 ? 'Plain' : s >= 50 ? 'Fairly hard' : 'Dense';
  return { score: s, label, grade: Math.max(1, Math.round(0.39 * (ws.length / ss.length) + 11.8 * (syl / ws.length) - 15.59)) };
}

/** Words used 4+ times (ignoring little words), and repeated three-word phrases. */
export function repeats(text, min = 4) {
  const counts = new Map();
  for (const w of words(text)) {
    const k = w.toLowerCase().replace(/[’']s$/, '');
    if (k.length < 4 || STOP.has(k)) continue;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const top = [...counts].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([word, n]) => ({ word, n }));
  const ws = words(text).map(w => w.toLowerCase());
  const tri = new Map();
  for (let i = 0; i + 2 < ws.length; i++) {
    const g = ws.slice(i, i + 3);
    if (g.every(w => STOP.has(w))) continue;
    const k = g.join(' ');
    tri.set(k, (tri.get(k) || 0) + 1);
  }
  const phrases = [...tri].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([phrase, n]) => ({ phrase, n }));
  return { top, phrases };
}

/** How many sentences start with the same word several times in a row or too often overall. */
export function starts(text) {
  const ss = sentences(text);
  const first = ss.map(s => (words(s)[0] || '').toLowerCase());
  const counts = new Map();
  first.forEach(w => counts.set(w, (counts.get(w) || 0) + 1));
  let runs = 0;
  for (let i = 2; i < first.length; i++) if (first[i] && first[i] === first[i - 1] && first[i] === first[i - 2]) runs++;
  const common = [...counts].filter(([w, n]) => w && n >= 4 && n / ss.length > 0.12).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([word, n]) => ({ word, n }));
  return { runs, common, total: ss.length };
}

/** Sentence-length profile: average, and a 5-bucket histogram. */
export function rhythm(text) {
  const lens = sentences(text).map(s => words(s).length);
  if (!lens.length) return null;
  const avg = lens.reduce((a, b) => a + b, 0) / lens.length;
  const edges = [6, 12, 20, 30];
  const buckets = [0, 0, 0, 0, 0];
  for (const n of lens) buckets[edges.findIndex(e => n <= e) === -1 ? 4 : edges.findIndex(e => n <= e)]++;
  return { avg: Math.round(avg * 10) / 10, longest: Math.max(...lens), buckets, labels: ['1–6', '7–12', '13–20', '21–30', '31+'] };
}

/** Share of words inside quotation marks. */
export function dialogueShare(text) {
  let spoken = 0;
  for (const m of text.matchAll(SPEECH)) spoken += words(m[1]).length;
  const all = words(text).length;
  return all ? spoken / all : 0;
}

/** Adverbs ending in -ly and "filter" verbs that put distance between reader and scene. */
export function habits(text) {
  const ws = words(text).map(w => w.toLowerCase());
  const adverbs = ws.filter(w => w.length > 4 && w.endsWith('ly') && !['family', 'only', 'early', 'lonely', 'lovely', 'friendly', 'holy', 'belly', 'silly', 'ugly', 'likely', 'daily', 'lily', 'bully', 'rally', 'supply', 'reply', 'apply', 'fly', 'july', 'italy', 'jelly'].includes(w));
  const filters = ws.filter(w => FILTER.includes(w));
  const count = (arr) => [...arr.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([word, n]) => ({ word, n }));
  const per = (n) => ws.length ? Math.round((n / ws.length) * 1000) : 0;
  return { adverbs: adverbs.length, adverbsPer1k: per(adverbs.length), topAdverbs: count(adverbs), filters: filters.length, filtersPer1k: per(filters.length), topFilters: count(filters) };
}

/** Everything at once. */
export function insights(text) {
  const ws = words(text).length;
  return { words: ws, readability: readability(text), rhythm: rhythm(text), dialogue: dialogueShare(text), repeats: repeats(text), starts: starts(text), habits: habits(text) };
}

/** Short, plain tips derived from an insights object. */
export function tips(r) {
  const out = [];
  if (r.words < 80) return ['Write a little more and the tips will appear.'];
  if (r.readability && r.readability.score < 50) out.push('Sentences run long or dense. Split a few to give readers room to breathe.');
  if (r.rhythm && r.rhythm.buckets[0] + r.rhythm.buckets[1] === 0) out.push('Every sentence is long. Try a short one after a long one for contrast.');
  if (r.rhythm && r.rhythm.buckets[3] + r.rhythm.buckets[4] === 0 && r.rhythm.avg < 9) out.push('Every sentence is short. One longer, flowing sentence can change the pace.');
  if (r.starts.runs) out.push(`${r.starts.runs} place${r.starts.runs > 1 ? 's' : ''} where three sentences in a row start the same way.`);
  if (r.habits.adverbsPer1k > 18) out.push('Lots of -ly adverbs. Stronger verbs often do the same job.');
  if (r.habits.filtersPer1k > 25) out.push('Many “saw / felt / noticed” lines. Describing the thing directly keeps readers inside the scene.');
  if (r.repeats.top.length && r.repeats.top[0].n >= 8) out.push(`“${r.repeats.top[0].word}” appears ${r.repeats.top[0].n} times. Vary it or cut a few.`);
  if (r.dialogue > 0.7) out.push('Mostly dialogue. A line of action or setting can anchor the scene.');
  if (r.dialogue < 0.02 && r.words > 600) out.push('No dialogue in this stretch. That is fine if it is deliberate.');
  return out.length ? out : ['Nothing stands out. Steady pace, varied sentences.'];
}
