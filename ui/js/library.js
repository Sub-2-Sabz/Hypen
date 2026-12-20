// Library: the shelf of books.
import { h, ic, icon, iconBtn, btn, sheet, menu, field, input, toast, fmt, confirmSheet } from './lib.js';
import { S, newBook, openBook, removeBook, bookWords, touch, saveSettings } from './state.js';

export function libraryView(go) {
  const root = h('div', { class: 'view' });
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
  function draw() {
    const books = S.books;
    root.replaceChildren(
      h('div', { class: 'appbar' }, h('img', { src: 'logo.svg', alt: '', style: { width: '36px', height: '36px', borderRadius: '8px', margin: '0 8px 0 12px' } }), h('div', { class: 'title' }, 'HyPen'), iconBtn('settings', 'Settings', () => go('settings'))),
      h('div', { class: 'scroll' }, books.length ? [
        h('div', { class: 'hero' }, h('h1', { class: 't-display' }, 'Your books')),
        h('div', { class: 'shelf' }, books.map(b => h('div', { class: 'book' },
          h('button', { class: 'cover sl', 'aria-label': `Open ${b.title}`, onClick: () => { openBook(b.id); go('write'); } }, h('span', { class: 'ink' }, h('i'), h('i'), h('i')), h('b', {}, b.title)),
          h('div', { class: 'row', style: { gap: 0, alignItems: 'flex-start' } }, h('div', { class: 'meta grow' }, b.author || 'No author yet', h('br'), `${fmt(bookWords(b))} words · ${b.chapters.length} ch.`),
            iconBtn('more', `Options for ${b.title}`, () => menu([
              { icon: 'edit', label: 'Rename or change author', onSelect: () => bookSheet(b) },
              { icon: 'trash', label: 'Delete book', danger: true, onSelect: async () => { if (await confirmSheet(`Delete “${b.title}”?`, `All ${b.chapters.length} chapters, notes and the story bible will be removed from this device. Back up first if you might want them.`)) { await removeBook(b.id); draw(); } } },
            ], b.title), { style: { width: '40px', height: '40px', marginTop: '-6px' } })))))] :
        h('div', { class: 'empty', style: { paddingTop: '12vh' } }, h('img', { src: 'logo.svg', alt: '' }), h('h1', { class: 't-display', style: { fontSize: '30px' } }, 'Your first book starts here'), h('p', { class: 't-body' }, 'Write with live autocorrect, plot hole warnings and a planner that knows your story.'), btn('New book', () => bookSheet(null), '', 'add'))),
      books.length ? h('button', { class: 'fab sl', onClick: () => bookSheet(null) }, ic('add'), 'New book') : null);
  }
  return { el: root, show: draw };
}
