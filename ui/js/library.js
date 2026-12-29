// Library: the home screen. A "continue writing" card, today's progress, quick tools and the shelf of books.
import { updateBanner } from './updater.js';
import { recapBanner } from './recap.js';
import { h, ic, icon, iconBtn, btn, riseWords, sheet, menu, field, input, toast, fmt, confirmSheet } from './lib.js';
import { S, on, newBook, openBook, removeBook, bookWords, touch, saveSettings, writtenToday } from './state.js';
import { bookDetailsSheet, statusLabel } from './bookmeta.js';
import { importSheet } from './import.js';
import { exportSheet } from './exporter.js';
import { autoFillBook } from './autofill.js';
import { themeSheet } from './theme.js';
import { countUp } from './stats.js';
import { pushBack } from './back.js';

const greeting = () => { const hr = new Date().getHours(); return hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'; };

/** Words written today across every book, and the current day streak. */
export function libraryStats() {
  const today = S.books.reduce((n, b) => n + writtenToday(b), 0);
  const days = new Set();
  for (const b of S.books) for (const [d, e] of Object.entries(b.log || {})) if (e.end - e.start > 0) days.add(d);
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    if (days.has(d)) streak++; else if (i > 0) break;
  }
  return { today, streak, total: S.books.reduce((n, b) => n + bookWords(b), 0) };
}

/** A circular progress ring. `value` 0..1. */
export const ring = (value, label, sub, size = 84) => {
  const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value));
  const wrap = h('div', { class: 'ring', style: { width: size + 'px', height: size + 'px' }, role: 'img', 'aria-label': `${label} ${sub || ''}` });
  wrap.innerHTML = `<svg viewBox="0 0 80 80"><circle class="trk" cx="40" cy="40" r="${r}"/><circle class="val" cx="40" cy="40" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${c}" style="--to:${c * (1 - v)}"/></svg>`;
  wrap.append(h('div', { class: 'ring-t' }, h('b', {}, label), sub ? h('span', {}, sub) : null));
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.querySelector('.val')?.style.setProperty('stroke-dashoffset', c * (1 - v))));
  return wrap;
};

export function libraryView(go) {
  const root = h('div', { class: 'view library' });

  function bookSheet(b) {
    const t = input({ value: b?.title || '', placeholder: 'The Glass Orchard', enterkeyhint: 'next' });
    const a = input({ value: b?.author ?? S.settings.author, placeholder: 'Pen name', enterkeyhint: 'done' });
    const save = (close) => {
      if (!t.value.trim()) return toast('Give your book a title.');
      if (b) { b.title = t.value.trim(); b.author = a.value.trim(); touch(b); close(); draw(); return; }
      if (a.value.trim() && !S.settings.author) { S.settings.author = a.value.trim(); saveSettings(); }
      const nb = newBook(t.value.trim(), a.value.trim()); close(); openBook(nb.id); go('write');
    };
    const s = sheet({ title: b ? 'Book details' : 'New book', body: h('div', {}, field('Title', t), field('Author', a)), actions: (close) => [btn('Cancel', close, 'text'), btn(b ? 'Save' : 'Start writing', () => save(close))] });
    t.addEventListener('keydown', e => e.key === 'Enter' && a.focus()); a.addEventListener('keydown', e => e.key === 'Enter' && save(s.close));
    setTimeout(() => t.focus(), 60);
  }

  const pickBook = (title, then) => {
    if (S.books.length === 1) return then(S.books[0]);
    menu(S.books.map(b => ({ label: b.title, sub: `${fmt(bookWords(b))} words`, icon: 'book', onSelect: () => then(b) })), title);
  };

  const bookMenu = (b) => menu([
    { icon: 'download', label: 'Export', sub: 'Word, PDF, EPUB and more', onSelect: () => exportSheet(b) },
    { icon: 'image', label: 'Details, cover and genres', onSelect: () => bookDetailsSheet(b, draw) },
    { icon: 'ai', label: 'Fill details with AI', sub: 'Synopsis, genres, tags and style', onSelect: () => autoFillBook(b, draw) },
    { icon: 'upload', label: 'Add chapters from a file or Google Doc', onSelect: () => importSheet({ go, book: b, onDone: draw }) },
    { icon: 'users', label: 'Characters', sub: 'Visualize your cast and build character sheets', onSelect: () => { openBook(b.id); go('cast'); } },
    { icon: 'brain', label: 'Brainstorm about this book', onSelect: () => { S.brainstorm.focus = b.id; go('brainstorm'); } },
    { divider: true },
    { icon: 'trash', label: 'Delete book', danger: true, onSelect: async () => { if (await confirmSheet(`Delete “${b.title}”?`, `All ${b.chapters.length} chapters, notes and the story bible will be removed from this device. Back up first if you might want them.`)) { await removeBook(b.id); draw(); } } },
  ], b.title);

  const open = (b) => { openBook(b.id); go('write'); };
  const coverEl = (b, cls = '') => h('button', { class: `cover sl ${b.cover ? 'has-img' : ''} ${cls}`, 'aria-label': `Open ${b.title}`, style: b.cover ? { backgroundImage: `url(${b.cover})` } : null, onClick: () => open(b) },
    b.cover ? null : [h('span', { class: 'ink' }, h('i'), h('i'), h('i')), h('b', {}, b.title)]);

  /** The cover story: the book you were writing, full width, with today's progress. */
  function continueCard(b, st) {
    const goal = S.settings.dailyGoal || 500, ch = b.chapters[b.chapters.length - 1];
    const pct = Math.min(100, Math.round(bookWords(b) / Math.max(1, b.plan?.goal?.total || 80000) * 100));
    return h('section', { class: `story ${b.cover ? 'has-img' : ''}`, style: { '--i': 0 } },
      h('div', { class: 'story-bg', 'data-initial': (b.title.trim()[0] || 'H').toUpperCase(), style: b.cover ? { backgroundImage: `url(${b.cover})` } : null }),
      h('div', { class: 'story-shade' }),
      h('div', { class: 'story-body' },
        h('p', { class: 'kicker' }, 'Continue writing'),
        h('h2', { class: 'story-title' }, riseWords(b.title, 2)),
        h('p', { class: 'story-meta' }, `${ch ? ch.title : 'No chapters yet'} · ${fmt(bookWords(b))} words · ${pct}% of your goal`),
        h('div', { class: 'story-row' }, btn('Write', () => open(b), '', 'write'), btn('Brainstorm', () => { S.brainstorm.focus = b.id; go('brainstorm'); }, 'tonal', 'brain'), ring(st.today / goal, fmt(st.today), `of ${fmt(goal)}`, 64))),
      h('span', { class: 'story-prog', 'aria-hidden': 'true' }, h('i', { style: { width: pct + '%' } })));
  }


  /** The tools as floating buttons: one round button that opens a short column of labelled ones. */
  let dialOpen = false;
  function dial(books) {
    const need = (fn) => books.length ? fn() : toast('Create a book first.');
    const items = [
      ['users', 'Characters', () => need(() => pickBook('Characters of which book?', b => { openBook(b.id); go('cast'); }))],
      ['brain', 'Brainstormer', () => go('brainstorm')],
      ['dict', 'Words', () => go('words')],
      ['stats', 'Stats', () => go('stats')],
      ['upload', 'Import', () => importSheet({ go, onDone: draw })],
      ['download', 'Export', () => need(() => pickBook('Export which book?', exportSheet))],
      ['palette', 'Themes', () => themeSheet(draw)]];
    let unback = null;
    const wrap = h('div', { class: `dial${books.length ? ' above' : ''}${dialOpen ? ' open' : ''}` });
    const set = (on) => {
      dialOpen = on; wrap.classList.toggle('open', on); toggle.setAttribute('aria-expanded', String(on));
      toggle.setAttribute('aria-label', on ? 'Close tools' : 'Tools');
      wrap.querySelectorAll('.dial-item').forEach(b => { b.tabIndex = on ? 0 : -1; });
      if (on && !unback) unback = pushBack(() => set(false));
      if (!on && unback) { const u = unback; unback = null; u(); }
    };
    const toggle = h('button', { class: 'dial-toggle sl', 'aria-expanded': String(dialOpen), 'aria-label': 'Tools', onClick: () => set(!dialOpen) },
      h('span', { class: 'dial-x', html: icon('apps') }));
    const list = h('div', { class: 'dial-list', role: 'menu' }, items.map(([ico, label, fn], i) =>
      h('button', { class: 'dial-item', role: 'menuitem', tabindex: -1, style: { '--i': i }, onClick: () => { set(false); fn(); } },
        h('span', { class: 'dial-label' }, label), h('span', { class: 'dial-btn', html: icon(ico) }))));
    wrap.append(h('div', { class: 'dial-scrim', onClick: () => set(false) }), list, toggle);
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(false); toggle.focus(); } });
    return wrap;
  }

  function draw() {
    const books = S.books, st = libraryStats();
    const name = S.settings.persona?.name || S.settings.author;
    const latest = [...books].sort((a, b) => b.updated - a.updated)[0];
    root.replaceChildren(
      h('div', { class: 'appbar mast' }, h('img', { class: 'mast-logo', src: 'logo.svg', alt: '' }), h('div', { class: 'title wordmark' }, 'HyPen', h('small', {}, new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))),
        iconBtn('upload', 'Import a novel', () => importSheet({ go, onDone: draw })), iconBtn('settings', 'Settings', () => go('settings'))),
      h('div', { class: 'scroll' },
        h('div', { class: 'hero' }, h('p', { class: 'kicker' }, name ? `${greeting()}, ${name}` : greeting()), h('h1', { class: 't-display headline' }, riseWords(books.length ? 'Your books' : 'Your first book starts here'))),
        recapBanner(),
        updateBanner(),
        books.length ? [
          continueCard(latest, st),
          h('div', { class: 'stats' },
            h('div', { class: 'stat-pill', style: { '--i': 1 } }, ic('flame'), h('b', {}, String(st.streak)), h('span', {}, st.streak === 1 ? 'day streak' : 'day streak')),
            h('div', { class: 'stat-pill', style: { '--i': 2 } }, ic('book'), h('b', {}, fmt(st.total)), h('span', {}, 'words in total')),
            h('div', { class: 'stat-pill', style: { '--i': 3 } }, ic('stats'), h('b', {}, String(books.length)), h('span', {}, books.length === 1 ? 'book' : 'books')))] : null,
        books.length ? [
          h('div', { class: 'sect-h' }, 'Shelf'),
          h('div', { class: 'shelf' }, books.map((b, i) => h('div', { class: 'book', style: { '--i': i + 3 } },
            coverEl(b),
            h('div', { class: 'row', style: { gap: 0, alignItems: 'flex-start' } },
              h('div', { class: 'meta grow' }, h('b', {}, b.title), h('br'), `${b.author || 'No author yet'} · ${fmt(bookWords(b))} words`, h('br'), `${statusLabel(b)}${b.genres?.length ? ' · ' + b.genres.slice(0, 2).join(' · ') : ''}`,
                h('div', { class: 'progress thin' }, h('i', { style: { width: Math.min(100, Math.round(bookWords(b) / Math.max(1, b.plan?.goal?.total || 80000) * 100)) + '%' } }))),
              iconBtn('more', `Options for ${b.title}`, () => bookMenu(b), { style: { width: '40px', height: '40px', marginTop: '-6px' } })))))] :
        h('div', { class: 'empty' }, h('img', { src: 'logo.svg', alt: '' }), h('p', { class: 't-body' }, 'Write with live autocorrect, plot hole warnings and a planner that knows your story.'),
          h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, btn('New book', () => bookSheet(null), '', 'add'), btn('Import a novel', () => importSheet({ go, onDone: draw }), 'outlined', 'upload')))),
      dial(books),
      books.length ? h('button', { class: 'fab sl', onClick: () => bookSheet(null) }, ic('add'), 'New book') : null);
  }
  const show = () => { draw(); root.querySelectorAll('.stat-pill b').forEach(b => { const raw = b.textContent, n = +raw.replace(/,/g, ''); if (Number.isFinite(n) && n > 1) countUp(b, n, 800); }); };
  on('update', () => { if (S.view === 'library') draw(); });
  return { el: root, show };
}
