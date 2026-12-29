// The numbers behind Recap (HyPen Wrapped). Pure functions with no browser dependencies, so they can be tested.
// Dates in the writing logs are UTC "YYYY-MM-DD" strings, the same as the rest of the app.

const DAY = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const STOP = new Set(('a about after again all also am an and any are as at be because been before being but by can could did do does done down each even ever few for from further get got had has have having he her here hers herself him himself his how i if in into is it its itself just like me more most my myself no nor not now of off on once only or other our ours out over own said same she should so some such than that the their theirs them then there these they this those through to too under until up us very was we were what when where which while who whom why will with would you your yours yourself then than came come went back around looked still one two').split(' '));

/**
 * Which year's recap is in season. It opens on 15 December and stays until 31 January.
 * `latest` is the newest year that can be shown at any time, so the recap stays reachable from Stats.
 */
export function recapWindow(now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const open = (m === 11 && d >= 15) || m === 0;
  const year = m === 0 ? y - 1 : y;
  const latest = (m === 11 && d >= 15) || m === 0 ? year : y - 1;
  return { open, year, latest };
}

/** "Night owl", "Early bird" and so on from the hour histogram. */
export function chronotype(hours) {
  const total = hours.reduce((a, b) => a + b, 0);
  if (total < 50) return null;
  const sum = (a, b) => hours.slice(a, b).reduce((x, y) => x + y, 0);
  const slots = [['Early bird', 'You write before the world wakes up.', sum(4, 9)], ['Daylight writer', 'Your best words come in the middle of the day.', sum(9, 17)],
    ['Evening writer', 'You find your story as the day winds down.', sum(17, 22)], ['Night owl', 'The quiet hours are when your story gets written.', sum(22, 24) + sum(0, 4)]];
  slots.sort((a, b) => b[2] - a[2]);
  const peak = hours.indexOf(Math.max(...hours));
  return { name: slots[0][0], line: slots[0][1], peak, share: Math.round(slots[0][2] * 100 / total) };
}

const fmtHour = (h) => `${((h + 11) % 12) + 1}${h < 12 ? ' am' : ' pm'}`;
export { fmtHour };

/** Read a writing voice from the text itself. Returns plain numbers plus a short persona. */
export function styleOf(text) {
  const t = String(text || '');
  const words = t.toLowerCase().match(/[a-z][a-z'’-]*/g) || [];
  if (words.length < 150) return null;
  const sentences = t.split(/(?<=[.!?…])["”’')\]]*\s+/).map(s => s.trim()).filter(s => s.split(/\s+/).length > 1);
  const lens = sentences.map(s => s.split(/\s+/).length);
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
  const longest = Math.max(0, ...lens);
  const spoken = (t.match(/[“"][^”"]{1,400}[”"]/g) || []).join(' ').split(/\s+/).filter(Boolean).length;
  const dialogue = Math.round(spoken * 100 / Math.max(1, t.split(/\s+/).length));
  const adverbs = words.filter(w => w.length > 4 && w.endsWith('ly') && !['family', 'only', 'early', 'really', 'lonely', 'lovely', 'ugly', 'belly', 'bully', 'rally', 'reply', 'supply', 'apply', 'italy', 'fly', 'july', 'holy', 'jelly', 'silly', 'ally'].includes(w)).length;
  const adverbPer1k = Math.round(adverbs * 1000 / words.length);
  const exclaim = (t.match(/!/g) || []).length, question = (t.match(/\?/g) || []).length, dashes = (t.match(/—|--/g) || []).length, ellipses = (t.match(/…|\.\.\./g) || []).length;
  const counts = new Map();
  for (const w of words) if (w.length > 3 && !STOP.has(w)) counts.set(w, (counts.get(w) || 0) + 1);
  const top = [...counts].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, n]) => ({ word: w, n }));
  const distinct = new Set(words).size;
  let persona;
  if (dialogue >= 45) persona = ['The Conversationalist', 'Your characters do most of the talking, and the scenes move because of it.'];
  else if (avg <= 10) persona = ['The Minimalist', 'Short sentences, quick beats. You trust the reader.'];
  else if (avg >= 20) persona = ['The Architect', 'Long, layered sentences. You build a scene brick by brick.'];
  else if (exclaim + question > words.length / 60) persona = ['The Firecracker', 'Questions and exclamations keep your pages loud and alive.'];
  else if (adverbPer1k <= 6) persona = ['The Clean Cutter', 'Few adverbs, strong verbs. Your prose is tight.'];
  else persona = ['The Storyteller', 'A balanced voice: description, action and dialogue in step.'];
  return { avg: Math.round(avg), longest, dialogue, adverbPer1k, exclaim, question, dashes, ellipses, top, vocab: Math.round(distinct * 100 / words.length), persona: persona[0], line: persona[1], words: words.length };
}

/** Count how often each cast member is named in the book text; most-mentioned first. */
export function castMentions(books) {
  const out = [];
  for (const b of books) {
    const text = b.chapters.map(c => c.text || '').join('\n');
    for (const c of b.bible?.cast || []) {
      const name = String(c.name || '').trim(); if (name.length < 2) continue;
      const first = name.split(/\s+/)[0];
      const re = new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
      const n = (text.match(re) || []).length;
      if (n) out.push({ name, book: b.title, n, role: c.role || '' });
    }
  }
  return out.sort((a, b) => b.n - a.n);
}

/** Everything the story pages show for one year. */
export function computeRecap(books, stats, year, now = Date.now()) {
  const pre = String(year);
  const perDay = {}, perBook = {};
  for (const b of books) for (const [d, e] of Object.entries(b.log || {})) {
    if (!d.startsWith(pre)) continue;
    const w = Math.max(0, (e.end || 0) - (e.start || 0)); if (!w) continue;
    perDay[d] = (perDay[d] || 0) + w; perBook[b.id] = (perBook[b.id] || 0) + w;
  }
  const days = Object.keys(perDay).sort();
  const words = days.reduce((n, d) => n + perDay[d], 0);
  const best = days.reduce((m, d) => perDay[d] > (m?.v || 0) ? { d, v: perDay[d] } : m, null);
  let longest = 0, run = 0, prev = null, runEnd = null, bestEnd = null;
  for (const d of days) { run = prev && Math.round((Date.parse(d) - Date.parse(prev)) / DAY) === 1 ? run + 1 : 1; if (run > longest) { longest = run; bestEnd = d; } prev = d; }
  const monthly = Array(12).fill(0);
  for (const d of days) monthly[+d.slice(5, 7) - 1] += perDay[d];
  const topMonth = monthly.indexOf(Math.max(...monthly));
  const ranked = books.map(b => ({ id: b.id, title: b.title, cover: b.cover || null, genres: b.genres || [], written: perBook[b.id] || 0, total: b.chapters.reduce((n, c) => n + (c.words || 0), 0), chapters: b.chapters.length }))
    .filter(b => b.written > 0).sort((a, b) => b.written - a.written);
  const startedBooks = books.filter(b => String(new Date(b.created || 0).getFullYear()) === pre).length;
  const ai = stats?.ai || { byDay: {}, byTask: {}, byBook: {} };
  const aiDays = Object.entries(ai.byDay || {}).filter(([d]) => d.startsWith(pre));
  const aiTotal = aiDays.reduce((n, [, v]) => n + v, 0);
  const taskNames = { chat: 'chat', brainstorm: 'the Brainstormer', rewrite: 'rewrites', words: 'word lookups', details: 'book details', visualize: 'character sheets', likeness: 'lookalikes', charchat: 'character chat', cast: 'cast scans' };
  const manualTasks = Object.entries(ai.byTask || {}).filter(([t]) => taskNames[t]).sort((a, b) => b[1] - a[1]);
  const aiBook = Object.entries(ai.byBook || {}).filter(([id]) => id !== '_library').sort((a, b) => (b[1].asked || 0) - (a[1].asked || 0))[0];
  const cast = castMentions(books);
  const text = books.map(b => b.chapters.map(c => c.text || '').join('\n')).join('\n');
  const topBookText = ranked[0] ? books.find(b => b.id === ranked[0].id).chapters.map(c => c.text || '').join('\n') : text;
  return {
    year, words, activeDays: days.length, avgPerDay: days.length ? Math.round(words / days.length) : 0, best, longest, longestEnd: bestEnd, monthly, topMonth, perDay,
    books: ranked, startedBooks, chapters: books.reduce((n, b) => n + b.chapters.length, 0), totalWords: books.reduce((n, b) => n + b.chapters.reduce((m, c) => m + (c.words || 0), 0), 0),
    ai: { total: aiTotal, asked: Math.round(aiTotal * (ai.total ? (ai.asked || 0) / ai.total : 0)), topTask: manualTasks[0] ? taskNames[manualTasks[0][0]] : null, topBook: aiBook ? (books.find(b => b.id === aiBook[0])?.title || stats?.names?.[aiBook[0]] || null) : null },
    cast: { count: books.reduce((n, b) => n + (b.bible?.cast?.length || 0), 0), top: cast[0] || null, list: cast.slice(0, 3) },
    hours: stats?.hours || Array(24).fill(0), chrono: chronotype(stats?.hours || Array(24).fill(0)),
    style: styleOf(topBookText.length > 600 ? topBookText : text),
    empty: words === 0,
  };
}

/** The pages, in order, each with the data it needs; pages with nothing to say are left out. */
export function recapPages(r) {
  const pages = [{ id: 'intro' }];
  if (r.empty) return [...pages, { id: 'empty' }];
  pages.push({ id: 'words' });
  if (r.best) pages.push({ id: 'best' });
  pages.push({ id: 'year' });
  if (r.chrono) pages.push({ id: 'hours' });
  if (r.books.length) pages.push({ id: 'books' });
  if (r.ai.total) pages.push({ id: 'ai' });
  if (r.cast.top) pages.push({ id: 'cast' });
  if (r.style) pages.push({ id: 'style' });
  pages.push({ id: 'card' });
  return pages;
}
