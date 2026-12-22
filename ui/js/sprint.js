// Writing sprints: a timer that counts the words you add while it runs, and remembers the result.
import { h, ic, btn, sheet, seg, toast, fmt } from './lib.js';
import { S, saveStats } from './state.js';

export const DURATIONS = [[10, '10 min'], [15, '15 min'], [25, '25 min'], [45, '45 min']];
export const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Add one finished sprint to the lifetime numbers. Pure apart from the saved object. */
export function recordSprint(stats, words, minutes) {
  const sp = stats.sprints; sp.count++; sp.words += Math.max(0, words); sp.minutes += minutes; sp.best = Math.max(sp.best, words);
  return sp;
}

let active = null;
export const sprintActive = () => !!active;

/**
 * Start a sprint. `count()` returns the current total words (of the book), `host` is where the pill goes.
 * Returns {stop}. Only one sprint runs at a time.
 */
export function startSprint({ minutes, count, host }) {
  if (active) return active;
  const t0 = Date.now(), end = t0 + minutes * 60000, base = count();
  const timeEl = h('b', {}, clock(minutes * 60000)), wordsEl = h('span', {}, '0 words');
  const bar = h('i'), pill = h('button', { class: 'sprint-pill sl', 'aria-label': 'Sprint timer. Tap to end it.' }, h('div', { class: 'sp-bar' }, bar), ic('clock'), timeEl, wordsEl);
  host.append(pill);
  let done = false;
  const written = () => Math.max(0, count() - base);
  const tick = () => {
    const left = end - Date.now();
    timeEl.textContent = clock(left); wordsEl.textContent = `${fmt(written())} words`;
    bar.style.width = Math.min(100, (1 - left / (minutes * 60000)) * 100) + '%';
    if (left <= 0) finish(true);
  };
  const timer = setInterval(tick, 500);
  function finish(complete) {
    if (done) return; done = true; clearInterval(timer); pill.remove(); active = null;
    const w = written(), spent = Math.max(1, Math.round((Date.now() - t0) / 60000));
    if (w > 0 || complete) { recordSprint(S.stats, w, spent); saveStats(); }
    sheet({ title: complete ? 'Sprint complete' : 'Sprint ended', body: h('div', { class: 'sprint-done' },
      h('b', { class: 'sp-big' }, fmt(w)), h('span', {}, `${w === 1 ? 'word' : 'words'} in ${spent} ${spent === 1 ? 'minute' : 'minutes'}`),
      h('p', { class: 't-small muted' }, w ? `That is about ${fmt(Math.round(w / spent * 60))} words an hour.${w >= S.stats.sprints.best && S.stats.sprints.count > 1 ? ' Your best sprint yet.' : ''}` : 'No words this time. Even a few lines count next round.')), actions: (close) => [btn('Done', close, 'text')] });
  }
  pill.addEventListener('click', () => { if (confirm('End this sprint now?')) finish(false); });
  active = { stop: () => finish(false) };
  tick();
  return active;
}

/** Ask how long, then start. */
export function sprintSheet(opts) {
  let minutes = 15;
  sheet({ title: 'Writing sprint', body: h('div', { class: 'stack' }, h('p', { class: 't-small muted' }, 'Write without stopping. The timer counts the words you add until it ends.'), seg(DURATIONS, minutes, v => minutes = v)),
    actions: (close) => [btn('Cancel', close, 'text'), btn('Start', () => { close(); startSprint({ ...opts, minutes }); toast('Go. The clock is running.'); })] });
}
