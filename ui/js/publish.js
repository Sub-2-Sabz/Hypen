// Publish tab: Royal Road hand-off, exports, backup and import.
import { core, b64ToBytes, saveFile, openUrl } from './bridge.js';
import { h, ic, icon, btn, sheet, toast, field, textarea, select, seg, fmt, bars, esc, uid } from './lib.js';
import { S, touch, chapter, bookWords, newChapter } from './state.js';
import { kvSet } from './store.js';

const FORMATS = [
  ['docx', 'Word document', '.docx · Word, Google Docs, Pages, WPS'], ['doc', 'Word 97–2003', '.doc · older Word versions'],
  ['pdf', 'PDF', '.pdf · fixed layout for sharing'], ['epub', 'EPUB e-book', '.epub · e-readers and Kindle apps'],
  ['odt', 'OpenDocument', '.odt · LibreOffice'], ['rtf', 'Rich text', '.rtf · works almost everywhere'],
  ['html', 'Web page', '.html'], ['md', 'Markdown', '.md'], ['txt', 'Plain text', '.txt'],
];
const safeName = (s) => (s || 'Untitled').replace(/&/g, ' and ').replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/ {2,}/g, ' ').trim().slice(0, 80) || 'Untitled';

export function publishView(go, flushEditor, reload) {
  const root = h('div', { class: 'view' });
  let scope = 'chapter', busy = null, chapterId = null;

  async function copyForRR(c) {
    flushEditor();
    const rr = (c.rr ||= { before: '', after: '' });
    try {
      const r = await core('royal_road', { title: c.title, html: c.html, before: rr.before, after: rr.after });
      if (navigator.clipboard && window.ClipboardItem) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([r.html], { type: 'text/html' }), 'text/plain': new Blob([r.text], { type: 'text/plain' }) })]);
      } else {
        const t = h('div', { contenteditable: 'true', style: { position: 'fixed', left: '-9999px' }, html: r.html });
        document.body.append(t); const rg = document.createRange(); rg.selectNodeContents(t); getSelection().removeAllRanges(); getSelection().addRange(rg); document.execCommand('copy'); t.remove();
      }
      toast('Chapter copied with formatting. Paste it into Royal Road’s editor.');
    } catch (e) { toast('Copy failed: ' + e.message); }
  }

  async function doExport(format) {
    flushEditor();
    const b = S.book, c = b.chapters.find(x => x.id === chapterId) || chapter();
    const chapters = scope === 'chapter' ? [c] : b.chapters;
    busy = format; draw();
    try {
      const r = await core('export', { book: { title: b.title, author: b.author, chapters: chapters.map(x => ({ title: x.title, html: x.html })) }, format });
      const name = safeName(scope === 'chapter' ? `${b.title} - ${c.title}` : b.title) + '.' + r.ext;
      const res = await saveFile(name, r.mime, b64ToBytes(r.b64));
      if (res !== 'cancelled') toast(r.lost ? `Exported. ${r.lost} characters outside Latin text can’t go in a PDF. Use Word for those.` : `${name} is ready.`);
    } catch (e) { toast('Export failed: ' + e.message); }
    busy = null; draw();
  }

  async function backup() {
    const data = JSON.stringify({ hypen: 1, saved: Date.now(), books: S.books });
    const res = await saveFile(`HyPen backup ${new Date().toISOString().slice(0, 10)}.json`, 'application/json', new TextEncoder().encode(data));
    if (res !== 'cancelled') toast('Backup saved.');
  }
  function restore() {
    const f = h('input', { type: 'file', accept: '.json,application/json', onChange: async () => {
      try {
        const j = JSON.parse(await f.files[0].text());
        if (j.hypen !== 1 || !Array.isArray(j.books)) throw new Error('This is not a HyPen backup.');
        let n = 0;
        for (const b of j.books) { if (S.books.some(x => x.id === b.id)) b.id = uid(); b.title += S.books.some(x => x.title === b.title) ? ' (restored)' : ''; await kvSet('book:' + b.id, b); S.books.push(b); n++; }
        toast(`${n} book${n === 1 ? '' : 's'} restored to your library.`); reload();
      } catch (e) { toast(e.message); }
    } });
    f.click();
  }
  function importText() {
    const f = h('input', { type: 'file', accept: '.txt,.md,.html,.htm,text/plain,text/html', onChange: async () => {
      const file = f.files[0]; const t = await file.text();
      let html;
      if (/\.html?$/i.test(file.name)) html = await core('clean_html', { html: t });
      else html = t.split(/\n\s*\n/).map(p => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
      const c = newChapter(file.name.replace(/\.[^.]+$/, '')); c.html = html; c.text = (await core('plain', { html })); c.words = c.text.split(/\s+/).filter(Boolean).length;
      S.book.chapters.push(c); touch(); toast(`Imported “${c.title}” as a new chapter.`); draw();
    } });
    f.click();
  }

  function draw() {
    const b = S.book;
    if (!chapterId || !b.chapters.some(c => c.id === chapterId)) chapterId = S.chapterId;
    const c = b.chapters.find(x => x.id === chapterId) || b.chapters[0];
    const rr = (c.rr ||= { before: '', after: '' });
    const checks = [[!!c.title.trim(), 'Chapter has a title'], [(c.words || 0) >= 300, `Chapter length (${fmt(c.words)} words)`], [!!b.title.trim(), 'Book has a title']];
    root.replaceChildren(
      h('div', { class: 'appbar' }, h('div', { class: 'title' }, 'Publish', h('small', {}, b.title))),
      h('div', { class: 'scroll' }, h('div', { class: 'pad stack wide' },
        h('section', { class: 'card stack' },
          h('div', { class: 't-title-l' }, 'Royal Road'),
          h('p', { class: 't-small muted' }, 'Royal Road has no public upload API, so HyPen prepares your chapter in its exact format and hands it off in two taps. No password ever leaves your device.'),
          field('Chapter', select(b.chapters.map(x => [x.id, x.title]), c.id, v => { chapterId = v; draw(); })),
          field('Author’s note before (optional)', textarea({ value: rr.before, rows: 2, onInput: e => { rr.before = e.target.value; touch(); } })),
          field('Author’s note after (optional)', textarea({ value: rr.after, rows: 2, onInput: e => { rr.after = e.target.value; touch(); } })),
          h('div', { class: 'list' }, checks.map(([ok, l]) => h('div', { class: 'li', style: { minHeight: '40px' } }, h('span', { class: 'lead', style: { color: ok ? 'var(--ok)' : 'var(--warn)' }, html: icon(ok ? 'check' : 'warn') }), l))),
          h('div', { class: 'row wrap' }, btn('Copy chapter', () => copyForRR(c), '', 'copy'), btn('Copy title', () => { navigator.clipboard?.writeText(c.title); toast('Title copied.'); }, 'outlined'), btn('Open Royal Road', () => openUrl('https://www.royalroad.com/author-dashboard'), 'tonal', 'external')),
          h('ol', { class: 't-small muted', style: { margin: 0, paddingLeft: '20px' } }, h('li', {}, 'Tap Copy chapter.'), h('li', {}, 'Open Royal Road, then your fiction, then New chapter.'), h('li', {}, 'Paste the title and the text, then publish or schedule.'))),
        h('section', { class: 'card stack' },
          h('div', { class: 't-title-l' }, 'Export'),
          seg([['chapter', 'This chapter'], ['book', `Whole book (${fmt(bookWords(b))} words)`]], scope, v => scope = v),
          h('div', { class: 'list' }, FORMATS.map(([k, name, sub]) => h('button', { class: 'li sl', disabled: !!busy, onClick: () => doExport(k) }, h('span', { class: 'lead', html: icon('download') }), h('span', { class: 'grow' }, name, h('div', { class: 'sub' }, sub)), busy === k && bars())))),
        h('section', { class: 'card stack' },
          h('div', { class: 't-title-l' }, 'Backup and import'),
          h('p', { class: 't-small muted' }, 'Your books live on this device. Back them up before switching phones.'),
          h('div', { class: 'row wrap' }, btn('Back up library', backup, 'tonal', 'download'), btn('Restore backup', restore, 'outlined'), btn('Import text file', importText, 'outlined'))))));
  }
  return { el: root, show: draw };
}
