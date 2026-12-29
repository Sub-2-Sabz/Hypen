// Recap (HyPen Wrapped): a swipeable story of your writing year, shown from 15 December to 31 January
// and always available from Stats. Tap right or left to move, hold to pause, swipe down to close.
import { h, ic, icon, iconBtn, btn, toast, fmt } from './lib.js';
import { S, saveSettings } from './state.js';
import { pushBack } from './back.js';
import { saveFile } from './bridge.js';
import { countUp } from './stats.js';
import { recapWindow, computeRecap, recapPages, fmtHour } from './recapcore.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' });
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const PAGE_MS = 6500;

/** Words that animate in one by one. */
const rise = (text, base = 0, cls = '') => h('span', { class: `rc-line ${cls}` }, String(text).split(' ').flatMap((w, i) => [h('span', { class: 'rc-w', style: { '--i': base + i } }, h('i', {}, w)), ' ']));
const num = (n, cls = '') => { const el = h('span', { class: `rc-num ${cls}` }, fmt(n)); queueMicrotask(() => setTimeout(() => countUp(el, n, 1400), 350)); return el; };
const label = (t, i = 0) => h('p', { class: 'rc-label', style: { '--i': i } }, t);
const small = (t, i = 3) => h('p', { class: 'rc-small', style: { '--i': i } }, t);

/** A cover for a book: the picture if it has one, a typographic one if not. */
const miniCover = (b) => h('div', { class: `rc-cover ${b.cover ? 'img' : ''}`, style: b.cover ? { backgroundImage: `url(${b.cover})` } : null }, b.cover ? null : h('b', {}, b.title));

/** The year as twelve rows of days, darker for more words. */
function heatmap(r) {
  const y = r.year, max = Math.max(1, ...Object.values(r.perDay));
  const grid = h('div', { class: 'rc-heat' });
  for (let m = 0; m < 12; m++) {
    grid.append(h('b', { class: 'rc-mo' }, MONTHS[m][0]));
    const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= 31; d++) {
      const cell = h('i', { class: 'rc-cell' });
      if (d > n) { cell.style.visibility = 'hidden'; grid.append(cell); continue; }
      const key = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, v = r.perDay[key] || 0;
      cell.style.setProperty('--a', v ? (0.3 + 0.7 * Math.min(1, v / max)).toFixed(2) : '0.08');
      cell.style.setProperty('--d', (m * 40 + d * 9) + 'ms');
      if (v) { cell.classList.add('on'); cell.title = `${key}: ${v} words`; }
      grid.append(cell);
    }
  }
  return grid;
}

const bars = (values, hi, fmtLabel) => {
  const max = Math.max(1, ...values);
  return h('div', { class: 'rc-bars' }, values.map((v, i) => h('div', { class: `rc-bar ${i === hi ? 'hi' : ''}`, style: { '--h': (v / max * 100).toFixed(1) + '%', '--i': i } }, h('i', {}), fmtLabel ? h('span', {}, fmtLabel(i)) : null)));
};

const PAGES = {
  intro: (r) => ({ tone: 'dark', body: [label('HyPen', 0), h('h1', { class: 'rc-title' }, rise('Recap', 1)), h('div', { class: 'rc-year' }, ...String(r.year).split('').map((c, i) => h('b', { style: { '--i': i + 3 } }, c))), small(`Your year of writing, in numbers.`, 6), h('div', { class: 'rc-corner', 'aria-hidden': 'true' })] }),
  empty: (r) => ({ tone: 'light', body: [label(`${r.year}`), h('h2', { class: 'rc-head' }, rise('Nothing logged yet.', 1)), small('Write a few words and they will show up here. Your next recap starts today.', 4)] }),
  words: (r) => ({ tone: 'light', body: [label('You wrote'), h('div', { class: 'rc-big' }, num(r.words)), h('h2', { class: 'rc-head' }, rise('words this year.', 2)), small(`That is about ${fmt(Math.max(1, Math.round(r.words / 250)))} pages${r.words >= 40000 ? `, or ${(r.words / 80000).toFixed(1)} of an average novel` : ''}.`, 5)] }),
  best: (r) => ({ tone: 'accent', body: [label('Your biggest day'), h('h2', { class: 'rc-head' }, rise(longDate(r.best.d), 1)), h('div', { class: 'rc-big sm' }, num(r.best.v)), small('words in a single day.', 4),
    r.longest > 1 ? h('div', { class: 'rc-pair', style: { '--i': 6 } }, h('b', {}, num(r.longest)), h('span', {}, `days in a row at your longest streak, ending ${longDate(r.longestEnd)}.`)) : null] }),
  year: (r) => ({ tone: 'dark', body: [label('Your year, day by day'), heatmap(r), h('h2', { class: 'rc-head sm' }, rise(`${MONTHS[r.topMonth]} was your month.`, 2)),
    h('div', { class: 'rc-pair', style: { '--i': 5 } }, h('b', {}, num(r.activeDays)), h('span', {}, `days you wrote, about ${fmt(r.avgPerDay)} words on each.`))] }),
  hours: (r) => ({ tone: 'light', body: [label('When you write'), h('h2', { class: 'rc-head' }, rise(r.chrono.name + '.', 1)), bars(r.hours, r.chrono.peak, (i) => i % 6 === 0 ? String(i).padStart(2, '0') : ''), small(`${r.chrono.line} Your busiest hour is ${fmtHour(r.chrono.peak)}.`, 5)] }),
  books: (r) => { const [top, ...rest] = r.books, max = top.written; return { tone: 'accent', body: [label('Most written'), h('div', { class: 'rc-hero-book' }, miniCover(top), h('div', {}, h('h2', { class: 'rc-head sm' }, rise(top.title, 1)), h('p', { class: 'rc-small', style: { '--i': 4 } }, `${fmt(top.written)} words this year · ${top.chapters} ${top.chapters === 1 ? 'chapter' : 'chapters'}`))),
    rest.length ? h('div', { class: 'rc-list' }, rest.slice(0, 4).map((b, i) => h('div', { class: 'rc-row', style: { '--i': 5 + i, '--w': Math.max(6, b.written / max * 100).toFixed(0) + '%' } }, h('span', {}, b.title), h('i', {}), h('b', {}, fmt(b.written))))) : small(`${r.startedBooks ? `You started ${r.startedBooks} new ${r.startedBooks === 1 ? 'book' : 'books'} this year.` : 'One book, all your focus.'}`, 5)] }; },
  ai: (r) => ({ tone: 'dark', body: [label('Your co-writer'), h('div', { class: 'rc-big' }, num(r.ai.total)), h('h2', { class: 'rc-head' }, rise('times the AI helped you.', 2)),
    small([r.ai.asked ? `${fmt(r.ai.asked)} of them were questions you asked.` : '', r.ai.topTask ? `You used ${r.ai.topTask} the most.` : '', r.ai.topBook ? `It worked hardest on “${r.ai.topBook}”.` : ''].filter(Boolean).join(' '), 5)] }),
  cast: (r) => ({ tone: 'light', body: [label('Your lead character'), h('h2', { class: 'rc-giant' }, rise(r.cast.top.name, 1)), small(`Named ${fmt(r.cast.top.n)} times in “${r.cast.top.book}”.`, 4),
    r.cast.list.length > 1 ? h('div', { class: 'rc-chips', style: { '--i': 6 } }, r.cast.list.slice(1).map(c => h('span', {}, `${c.name} · ${fmt(c.n)}`))) : null,
    small(`${fmt(r.cast.count)} ${r.cast.count === 1 ? 'character' : 'characters'} in your casts.`, 7)] }),
  style: (r) => { const s = r.style; return { tone: 'accent', body: [label('Your writing voice'), h('h2', { class: 'rc-head' }, rise(s.persona, 1)), small(s.line, 3),
    h('div', { class: 'rc-grid' }, [[s.avg, 'words per sentence'], [s.dialogue + '%', 'is dialogue'], [s.adverbPer1k, 'adverbs per 1,000'], [s.longest, 'words, your longest sentence']].map(([v, l], i) => h('div', { style: { '--i': 4 + i } }, h('b', {}, String(v)), h('span', {}, l)))),
    s.top.length ? h('div', { class: 'rc-chips', style: { '--i': 9 } }, s.top.map(t => h('span', {}, `${t.word} ×${t.n}`))) : null] }; },
  card: (r, api) => ({ tone: 'dark', body: [label('Share'), h('div', { class: 'rc-card', style: { '--i': 1 } }, h('b', {}, `HyPen Recap ${r.year}`), h('div', { class: 'big' }, fmt(r.words)), h('span', {}, 'words written'),
    h('ul', {}, summaryLines(r).map(t => h('li', {}, t)))),
    h('div', { class: 'rc-actions', style: { '--i': 3 } }, btn('Save image', api.share, '', 'download'), btn('Close', api.close, 'text'))] }),
};

export function summaryLines(r) {
  return [r.best && `Best day: ${fmt(r.best.v)} words on ${longDate(r.best.d)}`, r.longest > 1 && `Longest streak: ${r.longest} days`, r.activeDays && `${fmt(r.activeDays)} days written`,
    r.books[0] && `Most written: ${r.books[0].title}`, r.style && `Voice: ${r.style.persona}`, r.chrono && `${r.chrono.name}, busiest at ${fmtHour(r.chrono.peak)}`].filter(Boolean).slice(0, 5);
}

/** Draw the share picture (1080 x 1920). Returns a PNG blob. */
export function recapImage(r) {
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), serif = '"Iowan Old Style","Palatino Linotype",Georgia,serif', sans = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  // cut corner, the HyPen mark
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(W - 330, 0); g.lineTo(W, 330); g.lineTo(W, 0); g.closePath(); g.globalAlpha = .06; g.fill(); g.globalAlpha = 1;
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(W - 330, 0); g.lineTo(W, 330); g.stroke();
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `600 44px ${sans}`; g.fillText('HyPen Recap', 90, 170);
  g.font = `800 330px ${serif}`; g.fillText(String(r.year), 74, 520);
  g.font = `500 54px ${sans}`; g.globalAlpha = .7; g.fillText('You wrote', 90, 760); g.globalAlpha = 1;
  let size = 260; g.font = `800 ${size}px ${serif}`; const wtxt = fmt(r.words); while (g.measureText(wtxt).width > W - 180 && size > 90) { size -= 10; g.font = `800 ${size}px ${serif}`; }
  g.fillText(wtxt, 84, 760 + size * 0.95);
  g.font = `500 54px ${sans}`; g.fillText('words this year', 90, 760 + size * 0.95 + 80);
  let y = 1240; g.fillStyle = '#fff'; g.globalAlpha = .25; g.fillRect(90, y - 70, W - 180, 2); g.globalAlpha = 1;
  g.font = `500 50px ${sans}`;
  for (const line of summaryLines(r)) { let t = line; while (g.measureText(t).width > W - 180 && t.length > 8) t = t.slice(0, -2); g.fillText(t === line ? t : t.trimEnd() + '…', 90, y); y += 92; }
  g.font = `500 36px ${sans}`; g.globalAlpha = .55; g.fillText('Written with HyPen', 90, H - 110); g.globalAlpha = 1;
  return new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not draw the picture.')), 'image/png'));
}

/** Open the story. Returns { close }. */
export function openRecap(year) {
  const win = recapWindow(new Date());
  year ||= win.latest;
  const r = computeRecap(S.books, S.stats, year);
  const pages = recapPages(r);
  let i = 0, timer = 0, startedAt = 0, left = PAGE_MS, paused = false, closed = false;
  const bar = h('div', { class: 'rc-bars-top' }, pages.map(() => h('i', {}, h('b', {}))));
  const stage = h('div', { class: 'rc-stage' });
  const root = h('div', { class: 'recap', role: 'dialog', 'aria-modal': 'true', 'aria-label': `Recap ${year}` },
    bar, h('button', { class: 'rc-x', 'aria-label': 'Close recap', onClick: () => close(), html: icon('close') }), stage,
    h('button', { class: 'rc-tap l', 'aria-label': 'Previous', onClick: () => go(i - 1) }), h('button', { class: 'rc-tap r', 'aria-label': 'Next', onClick: () => go(i + 1) }));
  const unback = pushBack(() => close());
  const api = {
    close: () => close(),
    share: async () => { try { const blob = await recapImage(r); const res = await saveFile(`HyPen Recap ${year}.png`, 'image/png', new Uint8Array(await blob.arrayBuffer())); toast(res === 'cancelled' ? 'Cancelled.' : 'Saved your recap picture.'); } catch (e) { toast(e.message || 'Could not save the picture.'); } },
  };
  function tick() { clearTimeout(timer); if (paused || pages[i].id === 'card') return; startedAt = performance.now(); timer = setTimeout(() => go(i + 1), left); }
  function go(n) {
    if (n < 0) n = 0;
    if (n >= pages.length) { if (pages[i].id === 'card') return; n = pages.length - 1; }
    i = n; left = PAGE_MS;
    const p = PAGES[pages[i].id](r, api);
    stage.className = `rc-stage tone-${p.tone}`; stage.dataset.page = pages[i].id;
    stage.replaceChildren(h('div', { class: 'rc-page' }, p.body));
    [...bar.children].forEach((seg, k) => { seg.className = k < i ? 'done' : k === i ? 'now' : ''; seg.firstChild.style.animationDuration = PAGE_MS + 'ms'; });
    root.classList.toggle('last', pages[i].id === 'card');
    tick();
  }
  const pause = (on) => { if (on === paused) return; paused = on; root.classList.toggle('paused', on); if (on) { clearTimeout(timer); left = Math.max(400, left - (performance.now() - startedAt)); } else tick(); };
  let y0 = 0, t0 = 0;
  root.addEventListener('pointerdown', (e) => { y0 = e.clientY; t0 = performance.now(); if (!e.target.closest('button')) pause(true); });
  root.addEventListener('pointerup', (e) => { pause(false); if (e.clientY - y0 > 120 && performance.now() - t0 < 700) close(); });
  root.addEventListener('pointercancel', () => pause(false));
  const key = (e) => { if (e.key === 'ArrowRight' || e.key === ' ') go(i + 1); else if (e.key === 'ArrowLeft') go(i - 1); else if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  function close() {
    if (closed) return; closed = true; clearTimeout(timer); unback(); document.removeEventListener('keydown', key);
    root.classList.add('leaving'); setTimeout(() => root.remove(), calm() ? 0 : 320);
    S.settings.recap = { ...(S.settings.recap || {}), seen: Math.max(S.settings.recap?.seen || 0, year) }; saveSettings();
  }
  document.body.append(root);
  go(0);
  return { close, go, root };
}

/** True when the recap is in season and has not been dismissed for this year. */
export function recapDue(now = new Date()) { const w = recapWindow(now); return w.open && (S.settings.recap?.seen || 0) < w.year; }

/** The banner on the home screen (or null). */
export function recapBanner(now = new Date()) {
  const w = recapWindow(now);
  if (!w.open) return null;
  return h('button', { class: 'recap-banner sl', onClick: () => openRecap(w.year) },
    h('span', { class: 'rb-year' }, String(w.year)), h('span', { class: 'grow' }, h('b', {}, 'Your recap is ready'), h('div', { class: 't-small' }, 'See how your writing year went.')), h('span', { class: 'lead', html: icon('chev') }));
}

/** Show the story once per year, a moment after the app opens, but only from the home screen: never over your writing. */
export function startRecapPrompt() {
  setTimeout(() => {
    if (navigator.webdriver) return; // automated test browsers
    if (recapDue() && S.books.length && S.view === 'library' && !document.querySelector('.recap, .sheet, .scrim')) openRecap(recapWindow().year);
  }, 2500);
}
