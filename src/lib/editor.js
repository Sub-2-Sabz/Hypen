import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Color from '@tiptap/extension-color';
import TextStyle from '@tiptap/extension-text-style';
import FontFamily from '@tiptap/extension-font-family';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import CharacterCount from '@tiptap/extension-character-count';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import { Plugin, PluginKey, TextSelection, EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { invoke } from './ipc.js';
import { S } from './store.js';
import { h, ic, dialog, field, toast } from './ui.js';

// ---------- extra document styling: font size, line height, first-line indent ----------
const DocStyle = Extension.create({
  name: 'docStyle',
  addGlobalAttributes() {
    return [
      { types: ['textStyle'], attributes: { fontSize: {
        default: null,
        parseHTML: (el) => el.style.fontSize || null,
        renderHTML: (a) => (a.fontSize ? { style: `font-size:${a.fontSize}` } : {}),
      } } },
      { types: ['paragraph', 'heading'], attributes: {
        lineHeight: { default: null, parseHTML: (el) => el.style.lineHeight || null, renderHTML: (a) => (a.lineHeight ? { style: `line-height:${a.lineHeight}` } : {}) },
        indent: { default: null, parseHTML: (el) => el.style.textIndent || null, renderHTML: (a) => (a.indent ? { style: `text-indent:${a.indent}` } : {}) },
      } },
    ];
  },
  addCommands() {
    const blocks = (c, attrs) => ['paragraph', 'heading'].map((t) => c.updateAttributes(t, attrs)).some(Boolean);
    return {
      setFontSize: (s) => ({ chain }) => chain().setMark('textStyle', { fontSize: s }).run(),
      setLineHeight: (v) => ({ commands }) => blocks(commands, { lineHeight: v }),
      setIndent: (v) => ({ commands }) => blocks(commands, { indent: v }),
    };
  },
});

// ---------- live autocorrect (word level, rules live in Rust) ----------
const acCache = new Map();
function autoCorrectPlugin() {
  return new Plugin({
    key: new PluginKey('autocorrect'),
    props: {
      handleTextInput(view, from, _to, text) {
        const st = S.settings;
        if (!st.autocorrect || !/^[\s.,;:!?)\]"'”’—-]$/.test(text)) return false;
        const $f = view.state.doc.resolve(from);
        const blk = $f.parent;
        if (!blk.isTextblock || blk.type.name === 'codeBlock') return false;
        const before = blk.textBetween(0, $f.parentOffset, '\n', '\n');
        const m = before.match(/([\p{L}\p{M}][\p{L}\p{M}'’]*)$/u);
        if (!m) return false;
        correct(view, from - m[1].length, from, m[1], before.slice(0, before.length - m[1].length));
        return false; // let the typed character through immediately
      },
    },
  });
}

async function correct(view, start, end, word, ctx) {
  const st = S.settings;
  const k = `${word}|${st.caps ? ctx.slice(-3) : ''}`;
  let fixed = acCache.get(k);
  if (fixed === undefined) {
    const custom = st.extra[word.toLowerCase()];
    fixed = custom ?? (await invoke('autocorrect_word', { word, before: ctx, opts: { caps: st.caps, extra: st.extra } }).catch(() => null));
    if (acCache.size > 4000) acCache.clear();
    acCache.set(k, fixed ?? null);
  }
  if (!fixed) return;
  if (view.state.doc.textBetween(start, end, '\n', '\n') !== word) return; // user moved on
  view.dispatch(view.state.tr.insertText(fixed, start, end));
}
export const clearAutocorrectCache = () => acCache.clear();

// ---------- ghost text (AI continuation) ----------
export const ghostKey = new PluginKey('ghost');
const acceptGhost = (view) => {
  const g = ghostKey.getState(view.state);
  if (g?.text) view.dispatch(view.state.tr.insertText(g.text, g.pos));
};
function ghostPlugin() {
  return new Plugin({
    key: ghostKey,
    state: {
      init: () => ({ text: '', pos: 0 }),
      apply(tr, v) {
        const m = tr.getMeta(ghostKey);
        if (m) return m;
        return tr.docChanged || tr.selectionSet ? { text: '', pos: 0 } : v;
      },
    },
    props: {
      decorations(state) {
        const g = ghostKey.getState(state);
        if (!g.text) return null;
        return DecorationSet.create(state.doc, [Decoration.widget(g.pos, (view) => {
          const e = h('span', { class: 'ghost', title: 'Tab or tap to accept' }, g.text);
          e.addEventListener('pointerdown', (ev) => { ev.preventDefault(); acceptGhost(view); });
          return e;
        }, { side: 1 })]);
      },
      handleKeyDown(view, e) {
        const g = ghostKey.getState(view.state);
        if (!g.text) return false;
        if (e.key === 'Tab') { e.preventDefault(); acceptGhost(view); return true; }
        if (e.key === 'Escape') { view.dispatch(view.state.tr.setMeta(ghostKey, { text: '', pos: 0 })); return true; }
        return false;
      },
    },
  });
}
export const setGhost = (ed, text) => {
  const { to, empty } = ed.state.selection;
  if (!empty) return;
  ed.view.dispatch(ed.state.tr.setMeta(ghostKey, { text, pos: to }));
};

// ---------- find & replace ----------
const findKey = new PluginKey('find');
function search(doc, term, cs) {
  if (!term) return [];
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'g' : 'gi');
  const hits = [];
  doc.descendants((n, pos) => {
    if (!n.isText) return;
    for (const m of n.text.matchAll(re)) hits.push({ from: pos + m.index, to: pos + m.index + m[0].length });
  });
  return hits;
}
function findPlugin() {
  return new Plugin({
    key: findKey,
    state: {
      init: () => ({ term: '', cs: false, hits: [], cur: 0 }),
      apply(tr, v, _o, ns) {
        const m = tr.getMeta(findKey);
        let s = m ? { ...v, ...m } : v;
        if (m || tr.docChanged) {
          s = { ...s, hits: search(ns.doc, s.term, s.cs) };
          if (s.cur >= s.hits.length) s.cur = 0;
        }
        return s;
      },
    },
    props: {
      decorations(state) {
        const s = findKey.getState(state);
        if (!s.hits.length) return null;
        return DecorationSet.create(state.doc, s.hits.map((x, i) => Decoration.inline(x.from, x.to, { class: i === s.cur ? 'find-hit cur' : 'find-hit' })));
      },
    },
  });
}

export function findBar(ed) {
  const q = h('input', { class: 'fb-in', placeholder: 'Find' });
  const r = h('input', { class: 'fb-in', placeholder: 'Replace with' });
  const count = h('span', { class: 'fb-count' }, '0/0');
  const st = () => findKey.getState(ed.state);
  const set = (m) => ed.view.dispatch(ed.state.tr.setMeta(findKey, m));
  const show = () => {
    const s = st();
    count.textContent = s.hits.length ? `${s.cur + 1}/${s.hits.length}` : '0/0';
    const hit = s.hits[s.cur];
    if (hit) ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, hit.from, hit.to)).scrollIntoView());
  };
  const step = (d) => { const s = st(); if (!s.hits.length) return; set({ cur: (s.cur + d + s.hits.length) % s.hits.length }); show(); };
  q.addEventListener('input', () => { set({ term: q.value, cur: 0 }); show(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); if (e.key === 'Escape') bar.close(); });
  const replaceOne = () => { const s = st(); const x = s.hits[s.cur]; if (x) { ed.view.dispatch(ed.state.tr.insertText(r.value, x.from, x.to)); show(); } };
  const replaceAll = () => {
    const hits = st().hits;
    if (!hits.length) return;
    const tr = ed.state.tr;
    for (let i = hits.length - 1; i >= 0; i--) tr.insertText(r.value, hits[i].from, hits[i].to);
    ed.view.dispatch(tr);
    toast(`Replaced ${hits.length}`);
    show();
  };
  const bar = h('div', { class: 'findbar hidden' }, q, count,
    h('button', { onClick: () => step(-1), title: 'Previous' }, ic('keyboard_arrow_up')),
    h('button', { onClick: () => step(1), title: 'Next' }, ic('keyboard_arrow_down')),
    r, h('button', { class: 'txt', onClick: replaceOne }, 'Replace'), h('button', { class: 'txt', onClick: replaceAll }, 'All'),
    h('button', { onClick: () => bar.close(), title: 'Close' }, ic('close')));
  bar.open = () => {
    bar.classList.remove('hidden');
    const sel = ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to);
    if (sel && !sel.includes('\n')) { q.value = sel; set({ term: sel, cur: 0 }); show(); }
    q.focus(); q.select();
  };
  bar.close = () => { bar.classList.add('hidden'); set({ term: '', cur: 0 }); ed.commands.focus(); };
  return bar;
}

// ---------- auto-format the whole chapter (or selection) ----------
export async function autoFormat(ed) {
  const blocks = [];
  ed.state.doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    if (n.type.name !== 'codeBlock') blocks.push({ pos, text: n.textBetween(0, n.content.size, '\n', '\n') });
    return false;
  });
  const res = await invoke('format_blocks', { blocks: blocks.map((b) => b.text) });
  const tr = ed.state.tr;
  let n = 0;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const base = blocks[i].pos + 1;
    for (let k = res[i].length - 1; k >= 0; k--) {
      const [f, t, x] = res[i][k];
      tr.insertText(x, base + f, base + t);
      n++;
    }
  }
  if (n) ed.view.dispatch(tr);
  toast(n ? `Auto-format fixed ${n} spots` : 'Nothing to fix');
}

// ---------- editor ----------
export function createEditor(element, { content = '', onUpdate } = {}) {
  return new Editor({
    element,
    content,
    extensions: [
      StarterKit.configure({ history: { depth: 200 } }),
      Underline, TextStyle, Color, FontFamily, DocStyle, Subscript, Superscript,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ openOnClick: false, autolink: true }),
      Image.configure({ allowBase64: true }),
      Table.configure({ resizable: true }), TableRow, TableHeader, TableCell,
      TaskList, TaskItem.configure({ nested: true }),
      CharacterCount, Typography,
      Placeholder.configure({ placeholder: 'Start your story…' }),
      Extension.create({ name: 'hypenPlugins', addProseMirrorPlugins: () => [autoCorrectPlugin(), ghostPlugin(), findPlugin()] }),
    ],
    editorProps: { attributes: { class: 'doc', spellcheck: 'true' } },
    onUpdate: ({ editor }) => onUpdate?.(editor),
  });
}

// ---------- toolbar ----------
const FONTS = ['Georgia', 'Times New Roman', 'Palatino Linotype', 'Garamond', 'Book Antiqua', 'Cambria', 'Arial', 'Verdana', 'Trebuchet MS', 'Courier New'];
const SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '30px', '36px'];

export function toolbar(ed, find) {
  const refs = [];
  const run = (fn) => (e) => { e.preventDefault(); fn(ed.chain().focus()); };
  const btn = (icon, title, fn, active) => {
    const b = h('button', { class: 'tb', title, 'aria-label': title, onMousedown: (e) => e.preventDefault(), onClick: run(fn) }, ic(icon));
    if (active) refs.push(() => b.classList.toggle('on', !!active()));
    return b;
  };
  const sel = (opts, title, onPick, current) => {
    const s = h('select', { class: 'tb-sel', title, onChange: () => { onPick(s.value); ed.commands.focus(); } },
      opts.map(([v, l]) => h('option', { value: v }, l)));
    refs.push(() => { const c = current(); if (document.activeElement !== s) s.value = [...s.options].some((o) => o.value === c) ? c : s.options[0].value; });
    return s;
  };
  const color = (icon, title, apply) => {
    const i = h('input', { type: 'color', class: 'tb-color', value: '#000000', onInput: () => apply(i.value) });
    return h('label', { class: 'tb', title }, ic(icon), i);
  };
  const sep = () => h('span', { class: 'sep' });

  const heading = () => [1, 2, 3].find((l) => ed.isActive('heading', { level: l })) ?? 0;
  const inTable = () => ed.isActive('table');

  const bar = h('div', { class: 'toolbar' },
    btn('undo', 'Undo (Ctrl+Z)', (c) => c.undo().run()), btn('redo', 'Redo (Ctrl+Y)', (c) => c.redo().run()),
    btn('print', 'Print', () => window.print()), btn('search', 'Find & replace (Ctrl+F)', () => find.open()),
    btn('auto_fix_high', 'Auto-format chapter (smart quotes, dashes, spacing)', () => autoFormat(ed)),
    sep(),
    sel([['0', 'Normal'], ['1', 'Heading 1'], ['2', 'Heading 2'], ['3', 'Heading 3']], 'Paragraph style',
      (v) => (+v ? ed.chain().focus().setHeading({ level: +v }).run() : ed.chain().focus().setParagraph().run()), () => String(heading())),
    sel(FONTS.map((f) => [f, f]), 'Font', (v) => ed.chain().focus().setFontFamily(v).run(), () => (ed.getAttributes('textStyle').fontFamily || FONTS[0]).replace(/["']/g, '')),
    sel(SIZES.map((s) => [s, s.replace('px', '')]), 'Size', (v) => ed.chain().focus().setFontSize(v).run(), () => ed.getAttributes('textStyle').fontSize || '18px'),
    sep(),
    btn('format_bold', 'Bold (Ctrl+B)', (c) => c.toggleBold().run(), () => ed.isActive('bold')),
    btn('format_italic', 'Italic (Ctrl+I)', (c) => c.toggleItalic().run(), () => ed.isActive('italic')),
    btn('format_underlined', 'Underline (Ctrl+U)', (c) => c.toggleUnderline().run(), () => ed.isActive('underline')),
    btn('strikethrough_s', 'Strikethrough', (c) => c.toggleStrike().run(), () => ed.isActive('strike')),
    color('format_color_text', 'Text color', (v) => ed.chain().focus().setColor(v).run()),
    color('ink_highlighter', 'Highlight', (v) => ed.chain().focus().setHighlight({ color: v }).run()),
    btn('superscript', 'Superscript', (c) => c.toggleSuperscript().run(), () => ed.isActive('superscript')),
    btn('subscript', 'Subscript', (c) => c.toggleSubscript().run(), () => ed.isActive('subscript')),
    btn('format_clear', 'Clear formatting', (c) => c.unsetAllMarks().clearNodes().run()),
    sep(),
    btn('format_align_left', 'Align left', (c) => c.setTextAlign('left').run(), () => ed.isActive({ textAlign: 'left' })),
    btn('format_align_center', 'Center', (c) => c.setTextAlign('center').run(), () => ed.isActive({ textAlign: 'center' })),
    btn('format_align_right', 'Align right', (c) => c.setTextAlign('right').run(), () => ed.isActive({ textAlign: 'right' })),
    btn('format_align_justify', 'Justify', (c) => c.setTextAlign('justify').run(), () => ed.isActive({ textAlign: 'justify' })),
    sel([['', 'Spacing'], ['1', '1.0'], ['1.15', '1.15'], ['1.5', '1.5'], ['2', '2.0']], 'Line spacing', (v) => ed.chain().focus().setLineHeight(v || null).run(), () => ed.getAttributes('paragraph').lineHeight || ''),
    btn('format_indent_increase', 'First-line indent', () => {
      const on = ed.getAttributes('paragraph').indent;
      ed.chain().focus().setIndent(on ? null : '1.5em').run();
    }, () => !!ed.getAttributes('paragraph').indent),
    sep(),
    btn('format_list_bulleted', 'Bullets', (c) => c.toggleBulletList().run(), () => ed.isActive('bulletList')),
    btn('format_list_numbered', 'Numbered list', (c) => c.toggleOrderedList().run(), () => ed.isActive('orderedList')),
    btn('checklist', 'Checklist', (c) => c.toggleTaskList().run(), () => ed.isActive('taskList')),
    btn('format_quote', 'Block quote', (c) => c.toggleBlockquote().run(), () => ed.isActive('blockquote')),
    btn('horizontal_rule', 'Scene break', (c) => c.setHorizontalRule().run()),
    sep(),
    btn('link', 'Link', () => linkDialog(ed), () => ed.isActive('link')),
    btn('image', 'Insert image', () => pickImage(ed)),
    btn('table', 'Insert table', (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
    h('span', { class: 'table-tools' },
      btn('add', 'Add row', (c) => c.addRowAfter().run()), btn('title', 'Add column', (c) => c.addColumnAfter().run()), btn('delete', 'Delete table', (c) => c.deleteTable().run())),
  );
  const tt = bar.querySelector('.table-tools');
  refs.push(() => tt.classList.toggle('hidden', !inTable()));
  let raf;
  const refresh = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => refs.forEach((f) => f())); };
  ed.on('transaction', refresh);
  refresh();
  return bar;
}

function linkDialog(ed) {
  const url = field('Address', ed.getAttributes('link').href || 'https://');
  dialog('Link', url, [
    { label: 'Remove', fn: () => ed.chain().focus().unsetLink().run() },
    { label: 'Apply', fn: () => { const v = url.value.trim(); if (v) ed.chain().focus().extendMarkRange('link').setLink({ href: v }).run(); } },
  ]);
}

function pickImage(ed) {
  const inp = h('input', { type: 'file', accept: 'image/*' });
  inp.onchange = () => {
    const f = inp.files[0];
    if (!f) return;
    if (f.size > 6e6) return toast('Image is over 6 MB');
    const rd = new FileReader();
    rd.onload = () => ed.chain().focus().setImage({ src: rd.result }).run();
    rd.readAsDataURL(f);
  };
  inp.click();
}

// Swap in another chapter and drop undo history so Ctrl+Z can't cross chapters.
export function loadContent(ed, html) {
  ed.commands.setContent(html || '', false);
  ed.view.updateState(EditorState.create({ doc: ed.state.doc, plugins: ed.state.plugins }));
}
