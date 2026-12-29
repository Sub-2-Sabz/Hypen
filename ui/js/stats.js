// Stats: what you wrote, where you asked the AI for help, and how your writing habits look.
// Pure DOM/CSS charts in the theme colour. Data comes from each book's daily log and S.stats.
import { openRecap } from './recap.js';
import { recapWindow } from './recapcore.js';
import { h, ic, icon, iconBtn, seg, fmt, today } from './lib.js';
import { S, bookWords } from './state.js';

const DAY = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const calm = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const bookName = (id) => id === '_library' ? 'Brainstormer (whole library)' : (S.books.find(b => b.id === id)?.title || S.stats.names?.[id] || 'Deleted book');

/** Animate a number from 0 once it is on screen. */
export function countUp(el, to, ms = 900, fmtFn = fmt) {
  if (calm() || to < 2) { el.textContent = fmtFn(to); return; }
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = fmtFn(Math.round(to * e)); if (k < 1) requestAnimationFrame(step); };
  el.textContent = fmtFn(0);
  requestAnimationFrame(step);
}

/** Everything the page shows, computed from the logs. Pure, so it can be tested. */
export function computeStats(books, stats, range, now = Date.now()) {
  const perDay = {}, perBookDay = {};
  for (const b of books) for (const [d, e] of Object.entries(b.log || {})) {
    const w = Math.max(0, (e.end || 0) - (e.start || 0));
    if (!w) continue;
    perDay[d] = (perDay[d] || 0) + w;
    (perBookDay[b.id] ||= {})[d] = w;
  }
  const from = range === 'all' ? '0000-00-00' : iso(now - (range - 1) * DAY);
  const inRange = (d) => d >= from;
  const days = Object.keys(perDay).filter(inRange).sort();
  const written = days.reduce((n, d) => n + perDay[d], 0);
  const best = days.reduce((m, d) => perDay[d] > (m?.v || 0) ? { d, v: perDay[d] } : m, null);
  const byBook = books.map(b => {
    const w = Object.entries(perBookDay[b.id] || {}).filter(([d]) => inRange(d)).reduce((n, [, v]) => n + v, 0);
    const lens = b.chapters.map(c => c.words || 0);
    return { id: b.id, title: b.title, written: w, total: bookWords(b), chapters: b.chapters.length, avg: lens.length ? Math.round(lens.reduce((a, c) => a + c, 0) / lens.length) : 0, longest: Math.max(0, ...lens), status: b.status, goal: b.plan?.goal?.total || 0, active: Object.keys(perBookDay[b.id] || {}).length };
  });
  // streaks over all time
  const all = new Set(Object.keys(perDay));
  let cur = 0; for (let i = 0; i < 1500; i++) { if (all.has(iso(now - i * DAY))) cur++; else if (i > 0) break; }
  let longest = 0, run = 0, prev = null;
  for (const d of [...all].sort()) { run = prev && Math.round((Date.parse(d) - Date.parse(prev)) / DAY) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  const ai = stats.ai, aiBooks = Object.entries(ai.byBook).map(([id, v]) => ({ id, asked: v.asked, auto: v.auto })).sort((a, b) => (b.asked + b.auto * .001) - (a.asked + a.auto * .001));
  return { perDay, perBookDay, days, written, best, byBook, streak: { cur, longest }, activeDays: days.length, avg: days.length ? Math.round(written / days.length) : 0, aiBooks, from,
    totalWords: books.reduce((n, b) => n + bookWords(b), 0), chapters: books.reduce((n, b) => n + b.chapters.length, 0) };
}

/** Evenly sized buckets for the main bar chart: days for 7/30, weeks for "all". */
export function buckets(perDay, range, now = Date.now()) {
  const out = [];
  if (range === 'all') {
    for (let w = 25; w >= 0; w--) {
      let v = 0; for (let i = 0; i < 7; i++) v += perDay[iso(now - (w * 7 + i) * DAY)] || 0;
      out.push({ v, label: iso(now - (w * 7 + 6) * DAY).slice(5), title: `Week of ${iso(now - (w * 7 + 6) * DAY)}` });
    }
    return out;
  }
  for (let i = range - 1; i >= 0; i--) { const d = iso(now - i * DAY); out.push({ v: perDay[d] || 0, label: new Date(now - i * DAY).toLocaleDateString('en-US', { weekday: 'narrow' }), title: new Date(now - i * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }); }
  return out;
}

const card = (title, sub, ...kids) => h('section', { class: 'st-card' }, h('div', { class: 'st-h' }, h('b', {}, title), sub ? h('span', {}, sub) : null), ...kids);

const tile = (i, icon, value, label, fmtFn) => {
  const n = h('b', {}, '0');
  const el = h('div', { class: 'st-tile', style: { '--i': i } }, ic(icon), n, h('span', {}, label));
  requestAnimationFrame(() => countUp(n, value, 900, fmtFn));
  return el;
};

function barChart(list, unit = 'words') {
  const max = Math.max(1, ...list.map(b => b.v)), top = list.findIndex(b => b.v === max && max > 1);
  const step = list.length > 14 ? Math.ceil(list.length / 6) : 1;
  const chart = h('div', { class: 'st-bars', role: 'img', 'aria-label': `Bar chart of ${unit}. Highest: ${fmt(max)}.`, style: { '--n': list.length } },
    list.map((b, i) => h('div', { class: 'st-col' + (i === top ? ' top' : ''), title: `${b.title}: ${fmt(b.v)} ${unit}`, style: { '--i': i } },
      h('i', { style: { '--h': Math.max(b.v ? 4 : 1, Math.round(b.v / max * 100)) + '%' } }),
      h('em', {}, i % step === 0 || i === list.length - 1 ? b.label : ''))));
  const tip = h('div', { class: 'st-tip', 'aria-live': 'polite' }, max > 1 ? `Best: ${fmt(max)} ${unit}` : `No ${unit} yet`);
  chart.addEventListener('click', (e) => { const c = e.target.closest('.st-col'); if (c) tip.textContent = c.title; });
  return h('div', {}, chart, tip);
}

function heatmap(perDay, now = Date.now()) {
  const weeks = 20, max = Math.max(1, ...Object.values(perDay));
  const start = new Date(now); start.setHours(12, 0, 0, 0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
  const cells = [];
  for (let w = 0; w < weeks; w++) for (let d = 0; d < 7; d++) {
    const t = start.getTime() + (w * 7 + d) * DAY, k = iso(t), v = perDay[k] || 0;
    if (t > now) { cells.push(h('i', { class: 'fut' })); continue; }
    const lvl = v ? 1 + Math.min(3, Math.floor(v / max * 4 - 1e-9)) : 0;
    cells.push(h('i', { class: 'l' + lvl, title: `${k}: ${fmt(v)} words`, style: { '--i': w } }));
  }
  return h('div', { class: 'st-heat', role: 'img', 'aria-label': 'Writing activity over the last 20 weeks' }, cells);
}

function hoursChart(hours) {
  const max = Math.max(1, ...hours), total = hours.reduce((a, b) => a + b, 0);
  const peak = hours.indexOf(max), lab = (x) => `${x % 12 || 12}${x < 12 ? 'am' : 'pm'}`;
  return h('div', {}, h('div', { class: 'st-hours', role: 'img', 'aria-label': 'Words by time of day' },
    hours.map((v, i) => h('i', { title: `${lab(i)}: ${fmt(v)} words`, class: i === peak && total ? 'top' : '', style: { '--h': Math.max(v ? 6 : 2, Math.round(v / max * 100)) + '%', '--i': i } }))),
    h('div', { class: 'st-axis' }, h('span', {}, '12am'), h('span', {}, '6am'), h('span', {}, '12pm'), h('span', {}, '6pm')),
    h('div', { class: 'st-tip' }, total ? `You write most around ${lab(peak)}.` : 'Write a little and your best hours show up here.'));
}

/** A ranked list with a bar behind each row. */
export function rank(items, unit, empty) {
  if (!items.length) return h('div', { class: 'st-empty' }, empty);
  const max = Math.max(1, ...items.map(x => x.value));
  return h('div', { class: 'st-rank' }, items.map((x, i) => h('div', { class: 'st-row', style: { '--i': i } },
    h('div', { class: 'st-fill', style: { '--w': Math.max(3, Math.round(x.value / max * 100)) + '%' } }),
    h('span', { class: 'st-pos' }, String(i + 1)), h('span', { class: 'st-name' }, x.label, x.sub ? h('small', {}, x.sub) : null), h('b', {}, `${fmt(x.value)}${unit ? ' ' + unit : ''}`))));
}

export const ACHIEVEMENTS = (d, S_) => {
  const ai = S_.stats.ai, hrs = S_.stats.hours, night = hrs.slice(0, 5).reduce((a, b) => a + b, 0), dawn = hrs.slice(5, 8).reduce((a, b) => a + b, 0);
  const done = S_.books.filter(b => b.status === 'complete' || b.status === 'completed').length;
  return [
    ['First thousand', 'Write 1,000 words in total', d.totalWords, 1000],
    ['Ten thousand', 'Reach 10,000 words in total', d.totalWords, 10000],
    ['Novella', 'Reach 40,000 words in total', d.totalWords, 40000],
    ['Full novel', 'Reach 80,000 words in total', d.totalWords, 80000],
    ['One week', 'Write 7 days in a row', d.streak.longest, 7],
    ['One month', 'Write 30 days in a row', d.streak.longest, 30],
    ['Big day', 'Write 2,000 words in one day', Math.max(0, ...Object.values(d.perDay)), 2000],
    ['Chatty', 'Ask the AI 100 times', ai.asked, 100],
    ['Night owl', 'Write 500 words between midnight and 5am', night, 500],
    ['Early bird', 'Write 500 words between 5am and 8am', dawn, 500],
    ['Sprinter', 'Finish 5 writing sprints', S_.stats.sprints.count, 5],
    ['Finisher', 'Mark a book as complete', done, 1],
  ].map(([t, s, v, goal]) => ({ t, s, v, goal, ok: v >= goal }));
};

export function statsView(go) {
  const root = h('div', { class: 'view stats-view' });
  let range = 30;
  function draw() {
    const d = computeStats(S.books, S.stats, range), st = S.stats;
    const asked = st.ai.asked, topWrite = [...d.byBook].filter(b => b.written).sort((a, b) => b.written - a.written);
    const hasAny = S.books.length > 0;
    const pages = Math.round(d.totalWords / 250), mins = Math.round(d.totalWords / 238);
    const ach = ACHIEVEMENTS(d, S);
    const body = !hasAny ? h('div', { class: 'st-empty big' }, ic('stats'), h('b', {}, 'No stats yet'), h('span', {}, 'Create a book and write a few lines. Your words, streaks and AI help show up here.')) : [
      h('div', { class: 'st-tiles' },
        tile(1, 'book', d.written, range === 'all' ? 'words written' : `words, last ${range} days`),
        tile(2, 'flame', d.streak.cur, 'day streak', (n) => `${n}`),
        tile(3, 'clock', d.activeDays, d.activeDays === 1 ? 'day you wrote' : 'days you wrote', (n) => `${n}`),
        tile(4, 'write', d.avg, 'words on a writing day'),
        tile(5, 'ai', asked, asked === 1 ? 'question to the AI' : 'questions to the AI'),
        tile(6, 'stats', d.best?.v || 0, d.best ? `best day, ${d.best.d.slice(5)}` : 'best day')),
      card('Words over time', range === 'all' ? 'Weekly, last 26 weeks' : 'Daily', barChart(buckets(d.perDay, range))),
      card('Which books you wrote the most', range === 'all' ? 'All time' : `Last ${range} days`, rank(topWrite.map(b => ({ label: b.title, value: b.written, sub: `${pct(b.written, d.written)}% of your writing` })), 'words', 'No writing in this period yet.')),
      card('Which books you asked the AI about', 'Questions you asked, all time', rank(d.aiBooks.filter(x => x.asked).map(x => ({ label: bookName(x.id), value: x.asked, sub: x.auto ? `plus ${fmt(x.auto)} live suggestions` : '' })), 'asked', 'Ask the assistant or Brainstormer something and it shows up here.')),
      card('How you use the AI', `${fmt(st.ai.total)} calls in total`, rank(Object.entries(st.ai.byTask).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: TASKS[k] || k, value: v })), '', 'Nothing yet.'),
        h('div', { class: 'st-split' }, h('div', {}, h('b', {}, fmt(st.ai.asked)), h('span', {}, 'asked by you')), h('div', {}, h('b', {}, fmt(st.ai.auto)), h('span', {}, 'live suggestions')), h('div', {}, h('b', {}, pct(st.ai.auto, st.ai.total) + '%'), h('span', {}, 'automatic')))),
      card('Your last 20 weeks', 'Darker means more words', heatmap(d.perDay)),
      card('When you write', 'Words by hour of the day', hoursChart(st.hours)),
      card('Your books', null, h('div', { class: 'st-books' }, d.byBook.map((b, i) => h('div', { class: 'st-book', style: { '--i': i } },
        h('b', {}, b.title), h('span', {}, `${fmt(b.total)} words · ${b.chapters} ${b.chapters === 1 ? 'chapter' : 'chapters'} · avg ${fmt(b.avg)} · longest ${fmt(b.longest)}`),
        b.goal ? h('div', { class: 'progress thin' }, h('i', { style: { width: Math.min(100, pct(b.total, b.goal)) + '%' } })) : null,
        b.goal ? h('small', {}, `${pct(b.total, b.goal)}% of ${fmt(b.goal)} word goal · ${b.active} writing days`) : h('small', {}, `${b.active} writing days · no word goal set`))))),
      card('Writing sprints', null, st.sprints.count ? h('div', { class: 'st-split' }, h('div', {}, h('b', {}, fmt(st.sprints.count)), h('span', {}, 'sprints')), h('div', {}, h('b', {}, fmt(st.sprints.words)), h('span', {}, 'words in sprints')), h('div', {}, h('b', {}, fmt(st.sprints.best)), h('span', {}, 'best sprint'))) : h('div', { class: 'st-empty' }, 'Start a sprint from the editor menu. It times you and counts the words.')),
      card('In perspective', null, h('div', { class: 'st-facts' },
        h('p', {}, h('b', {}, fmt(pages)), ` printed pages at 250 words each.`),
        h('p', {}, h('b', {}, mins >= 120 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`), ' for someone to read it all.'),
        h('p', {}, h('b', {}, pct(d.totalWords, 95000) + '%'), ' of The Hobbit, by word count.'),
        h('p', {}, h('b', {}, fmt(d.chapters)), ` ${d.chapters === 1 ? 'chapter' : 'chapters'} across ${S.books.length} ${S.books.length === 1 ? 'book' : 'books'}.`))),
      card('Achievements', `${ach.filter(a => a.ok).length} of ${ach.length} earned`, h('div', { class: 'st-ach' }, ach.map((a, i) => h('div', { class: 'st-a' + (a.ok ? ' ok' : ''), style: { '--i': i }, title: a.s },
        h('span', { class: 'st-badge' }, ic(a.ok ? 'check' : 'stats')), h('div', {}, h('b', {}, a.t), h('small', {}, a.ok ? a.s : `${fmt(Math.min(a.v, a.goal))} of ${fmt(a.goal)}`)),
        a.ok ? null : h('div', { class: 'progress thin' }, h('i', { style: { width: pct(a.v, a.goal) + '%' } })))))),
    ];
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', () => go('library')), h('div', { class: 'title' }, 'Stats', h('small', {}, 'Your writing and your AI help'))),
      h('div', { class: 'scroll' }, h('div', { class: 'st-wrap' },
        hasAny ? recapEntry() : null,
        hasAny ? h('div', { class: 'st-range' }, seg([[7, '7 days'], [30, '30 days'], ['all', 'All time']], range, (v) => { range = v; draw(); })) : null, body)));
  }
  return { el: root, show: draw };
}
const TASKS = { chat: 'Side chat', brainstorm: 'Brainstormer', rewrite: 'Rewrite', words: 'Word help', details: 'Book details', visualize: 'Character sheets', likeness: 'Lookalikes', charchat: 'Character chat', cast: 'Finding characters', ghost: 'Ghost text', suggest: 'Idea chips', check: 'Story checks', fix: 'Auto-fix' };

/** Entry to the story of the year, with the year that is currently available. */
function recapEntry() {
  const w = recapWindow(new Date());
  return h('button', { class: 'recap-entry sl', onClick: () => openRecap(w.latest) },
    h('span', { class: 'rb-year' }, String(w.latest)), h('span', { class: 'grow' }, h('b', {}, 'Recap'), h('div', { class: 't-small' }, w.open ? 'Your year of writing is ready.' : `Your ${w.latest} in review.`)), h('span', { class: 'lead', html: icon('chev') }));
}
