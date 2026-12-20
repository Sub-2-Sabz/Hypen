// Import a novel: Google Docs link, Word file, web page, Markdown or pasted text.
// Everything is cut into chapters by the Rust core; the person reviews the result before it is added.
import { core, pickFile, httpGetBytes, canFetchLinks } from './bridge.js';
import { h, ic, btn, sheet, toast, field, input, textarea, seg, fmt, bars } from './lib.js';
import { S, newBook, newChapter, openBook, touch, persist } from './state.js';

const SPLITS = [['auto', 'Automatic'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['lines', '“Chapter” lines'], ['none', 'One chapter']];

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const docId = (u) => (String(u).match(/\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/) || String(u).match(/[?&]id=([\w-]{20,})/) || [])[1];

/** Read a picked or fetched source into something the core understands. */
async function sourceFromFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  if (/\.docx$/i.test(file.name)) return { kind: 'docx', b64: bytesToB64(new Uint8Array(await file.arrayBuffer())), name };
  if (/\.html?$/i.test(file.name)) return { kind: 'html', html: await file.text(), name };
  if (/\.(txt|md|markdown)$/i.test(file.name) || file.type.startsWith('text/')) return { kind: 'text', text: await file.text(), name };
  throw new Error(/\.doc$/i.test(file.name) ? 'Old .doc files cannot be read. In Word or Google Docs, save a copy as .docx and pick that.' : 'HyPen can import .docx, .html, .md and .txt files.');
}

async function sourceFromLink(url) {
  const id = docId(url);
  if (!id) throw new Error('That does not look like a Google Docs link. It should contain /document/d/ and a long code.');
  if (!canFetchLinks()) throw new Error('Opening Google Docs links works in the HyPen app. Here, download the document as Word (File, Download, Microsoft Word) and pick the file instead.');
  const bytes = await httpGetBytes(`https://docs.google.com/document/d/${id}/export?format=docx`);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Google asked for a sign-in, so that document is private. In Google Docs choose Share, then “Anyone with the link”, and try again. Or download it as Word and pick the file.');
  return { kind: 'docx', b64: bytesToB64(bytes), name: 'Google Doc' };
}

const parse = (src, split) => core({ docx: 'import_docx', html: 'import_html', text: 'import_text' }[src.kind], { ...src, split });

/**
 * Open the import flow. With `book`, chapters are added to that book; without it, a new book is made.
 */
export function importSheet({ go, book, onDone }) {
  const body = h('div', { class: 'stack' });
  const s = sheet({ title: book ? `Add chapters to “${book.title}”` : 'Import a novel', cls: 'tall', body, actions: null });
  let src = null, result = null, split = 'auto', title = '';

  const busy = (msg) => body.replaceChildren(h('div', { class: 'empty', style: { padding: '32px 0' } }, bars(), h('p', {}, msg)));
  async function load(getSource, label) {
    busy(label);
    try { src = await getSource(); await reparse('auto'); } catch (e) { toast(e.message); pick(); }
  }
  async function reparse(sp) {
    split = sp;
    result = await parse(src, split);
    title = title || result.title || src.name || '';
    review();
  }

  function pick() {
    const link = input({ type: 'url', placeholder: 'https://docs.google.com/document/d/…', inputmode: 'url', autocapitalize: 'off', 'aria-label': 'Google Docs link' });
    const paste = textarea({ rows: 5, placeholder: 'Paste your text here. Lines starting with # become chapter titles.', 'aria-label': 'Pasted text' });
    body.replaceChildren(
      h('p', { class: 't-small muted' }, 'HyPen splits the novel into chapters using its headings. You can check and change the split before anything is added.'),
      h('div', { class: 'card stack' }, h('div', { class: 't-title-m' }, 'Google Docs'),
        h('p', { class: 't-small muted' }, 'Paste the document’s link. It must be shared as “Anyone with the link can view”. Nothing is changed in Google Docs.'),
        link, btn('Import from link', () => link.value.trim() ? load(() => sourceFromLink(link.value.trim()), 'Fetching your document…') : toast('Paste a link first.'), '', 'upload')),
      h('div', { class: 'card stack' }, h('div', { class: 't-title-m' }, 'A file'),
        h('p', { class: 't-small muted' }, 'Word (.docx), web page (.html), Markdown or text. In Google Docs: File, Download, Microsoft Word.'),
        btn('Choose a file', async () => { const f = await pickFile('.docx,.html,.htm,.md,.markdown,.txt,text/plain,text/html'); if (f) load(() => sourceFromFile(f), `Reading ${f.name}…`); }, 'tonal', 'file')),
      h('div', { class: 'card stack' }, h('div', { class: 't-title-m' }, 'Paste text'), paste,
        btn('Use this text', () => paste.value.trim() ? load(async () => ({ kind: 'text', text: paste.value, name: 'Pasted text' }), 'Reading…') : toast('Paste some text first.'), 'tonal')));
  }

  function review() {
    const chs = result.chapters;
    const total = chs.reduce((n, c) => n + c.words, 0);
    const t = input({ value: title, 'aria-label': 'Book title', onInput: () => title = t.value });
    body.replaceChildren(
      !book && field('Book title', t),
      h('div', { class: 't-label muted' }, 'Split into chapters by'),
      h('div', { class: 'row wrap' }, SPLITS.map(([k, label]) => h('button', { class: 'chip sl', 'aria-pressed': String(k === split), onClick: () => { busy('Splitting…'); reparse(k).catch(e => { toast(e.message); pick(); }); } }, label))),
      h('div', { class: 't-small muted' }, `${chs.length} chapter${chs.length === 1 ? '' : 's'} · ${fmt(total)} words`),
      result.skipped_images ? h('p', { class: 't-small muted' }, `${result.skipped_images} picture${result.skipped_images === 1 ? ' was' : 's were'} left out. Add them again in the editor.`) : null,
      h('div', { class: 'card outlined list', style: { maxHeight: '38vh', overflowY: 'auto' } }, chs.slice(0, 200).map((c, i) => h('div', { class: 'li', style: { minHeight: '44px' } }, h('span', { class: 'grow' }, c.title, h('div', { class: 'sub' }, `${fmt(c.words)} words`))))),
      chs.length > 200 ? h('p', { class: 't-small muted' }, `…and ${chs.length - 200} more.`) : null,
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, btn('Back', () => pick(), 'text'), btn(book ? `Add ${chs.length} chapter${chs.length === 1 ? '' : 's'}` : 'Create book', commit)));
  }

  async function commit() {
    busy('Adding chapters…');
    try {
      const made = [];
      for (const c of result.chapters) {
        const ch = newChapter(c.title);
        ch.html = c.html; ch.words = c.words;
        ch.text = await core('plain', { html: c.html });
        made.push(ch);
      }
      let target = book;
      if (target) target.chapters.push(...made);
      else {
        target = newBook((title || 'Imported novel').trim(), S.settings.author);
        target.chapters = made;
      }
      touch(target);
      persist.flush?.(target);
      s.close();
      toast(`${made.length} chapter${made.length === 1 ? '' : 's'} added.`);
      if (!book) { openBook(target.id); go('write'); } else onDone?.();
    } catch (e) { toast(e.message); review(); }
  }

  pick();
}
