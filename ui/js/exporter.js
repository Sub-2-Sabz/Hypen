// Exporting a book or chapter: one implementation for the library menu, the editor menu and the Publish tab.
import { core, b64ToBytes, saveFile, lastSave } from './bridge.js';
import { h, icon, btn, sheet, toast, seg, fmt, bars } from './lib.js';
import { S, bookWords } from './state.js';

export const FORMATS = [
  ['docx', 'Word document', '.docx · Word, Google Docs, Pages, WPS'], ['pdf', 'PDF', '.pdf · fixed layout for sharing'],
  ['epub', 'EPUB e-book', '.epub · e-readers and Kindle apps'], ['doc', 'Word 97–2003', '.doc · older Word versions'],
  ['odt', 'OpenDocument', '.odt · LibreOffice'], ['rtf', 'Rich text', '.rtf · works almost everywhere'],
  ['html', 'Web page', '.html'], ['md', 'Markdown', '.md'], ['txt', 'Plain text', '.txt'],
];
export const safeName = (s) => (s || 'Untitled').replace(/&/g, ' and ').replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/ {2,}/g, ' ').trim().slice(0, 80) || 'Untitled';

/** Build and save one export. Returns a short result message, or null if the writer cancelled. Throws on failure. */
export async function exportBook(book, { format, chapters }) {
  const r = await core('export', { book: { title: book.title, author: book.author, cover: book.cover || '', synopsis: book.synopsis || '', genres: book.genres || [],
    font: S.settings.font === 'Book serif' ? '' : S.settings.font, chapters: chapters.map(x => ({ title: x.title, html: x.html })) }, format });
  const one = chapters.length === 1 && book.chapters.length > 1;
  const name = safeName(one ? `${book.title} - ${chapters[0].title}` : book.title) + '.' + r.ext;
  const res = await saveFile(name, r.mime, b64ToBytes(r.b64));
  if (res === 'cancelled') return null;
  if (r.lost) return `Exported. ${r.lost} characters outside Latin text can’t go in a PDF. Use Word for those.`;
  return res === 'shared' ? `${name} shared.` : lastSave.where ? `Saved ${name} to ${lastSave.where}.` : `${name} is ready.`;
}

/**
 * The export sheet. `flush()` writes the open editor back first. `chapterId` enables the "this chapter" scope.
 * Stays open after saving so several formats can be exported in a row.
 */
export function exportSheet(book, { chapterId, flush, scope: startScope } = {}) {
  flush?.();
  let scope = startScope || (chapterId ? 'chapter' : 'book'), busy = null, last = '';
  const body = h('div', { class: 'stack' });
  const draw = () => {
    const ch = book.chapters.find(c => c.id === chapterId);
    body.replaceChildren(
      chapterId ? seg([['chapter', 'This chapter'], ['book', 'Whole book']], scope, v => { scope = v; }) : h('div', { class: 't-small muted' }, `${book.title} · ${fmt(bookWords(book))} words · ${book.chapters.length} chapters`),
      h('div', { class: 'list' }, FORMATS.map(([k, name, sub]) => h('button', { class: 'li sl', disabled: !!busy, onClick: () => run(k) },
        h('span', { class: 'lead', html: icon('download') }), h('span', { class: 'grow' }, name, h('div', { class: 'sub' }, sub)), busy === k && bars()))),
      last ? h('div', { class: 'card t-small', role: 'status' }, last) : null,
      !book.cover ? h('p', { class: 't-small muted' }, 'Tip: add a cover in Details and it goes on the title page of EPUB and Word files.') : null, ch ? null : null);
  };
  async function run(format) {
    flush?.();
    const ch = book.chapters.find(c => c.id === chapterId);
    const chapters = scope === 'chapter' && ch ? [ch] : book.chapters;
    busy = format; draw();
    try {
      const msg = await exportBook(book, { format, chapters });
      if (msg) { last = msg; toast(msg); }
    } catch (e) { last = 'Export failed: ' + e.message; toast(last); }
    busy = null; draw();
  }
  draw();
  return sheet({ title: 'Export', cls: 'tall', body });
}
