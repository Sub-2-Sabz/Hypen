// The rich-text editor: contenteditable plus text maps, highlights and live autocorrect.
import { core } from './bridge.js';
import { h, uid, esc, debounce } from './lib.js';
import { S, knownWords, acOpts } from './state.js';
import { expandAt } from './snippets.js';
import { italicRanges, markItalics, italicShare, stripMarks, hasMarks, marksToHtml } from './thoughts.js';

const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'UL', 'OL', 'TABLE', 'TR', 'TD', 'TH', 'HR', 'PRE']);
const LINE = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'BLOCKQUOTE', 'TD', 'TH', 'PRE']);
const BOUNDARY = /[\s,.;:!?)"'\u201c\u201d\u2018\u2019-]/;

/** Flatten a DOM subtree into text + the text nodes that make it up (UTF-16 offsets, like Rust returns). */
export function buildMap(root) {
  let text = '';
  const segs = [];
  const nl = () => { if (text && !text.endsWith('\n')) text += '\n'; };
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { const s = text.length; text += c.data.replace(/\u00a0/g, ' '); segs.push({ node: c, s, e: text.length }); }
      else if (c.nodeType === 1) {
        if (c.tagName === 'BR') { text += '\n'; continue; }
        if (c.tagName === 'IMG') continue;
        const blk = BLOCKS.has(c.tagName);
        if (blk) nl();
        walk(c);
        if (blk) nl();
      }
    }
  };
  walk(root);
  return { text, segs };
}
function locate(map, pos, isEnd) {
  // segs are sorted by offset: binary search for the first seg ending at or after pos
  const segs = map.segs;
  let lo = 0, hi = segs.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (segs[mid].e < pos + (isEnd ? 0 : 1)) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < Math.min(lo + 2, segs.length); i++) { const g = segs[i]; if (isEnd ? (pos > g.s && pos <= g.e) : (pos >= g.s && pos < g.e)) return [g.node, pos - g.s]; }
  const last = map.segs[map.segs.length - 1];
  return last ? [last.node, last.node.data.length] : null;
}
export function makeRange(map, s, e) {
  const a = locate(map, s, false), b = locate(map, e, true);
  if (!a || !b) return null;
  const r = new Range();
  try { r.setStart(...a); r.setEnd(...b); } catch { return null; }
  return r;
}
/** Attributes that only exist to draw the interface (ghost text, margin dots). They never reach saved text. */
const UI_ATTRS = ['data-ghost', 'data-warn'];
function stripUi(root) {
  for (const a of UI_ATTRS) { root.removeAttribute?.(a); root.querySelectorAll(`[${a}]`).forEach(n => n.removeAttribute(a)); }
}

export function offsetOf(map, node, off) {
  if (node.nodeType === 3) { const g = map.segs.find(g => g.node === node); return g ? g.s + off : null; }
  const child = node.childNodes[off];
  if (child) for (const g of map.segs) if (child === g.node || child.contains(g.node) || (child.compareDocumentPosition(g.node) & Node.DOCUMENT_POSITION_FOLLOWING)) return g.s;
  let best = 0;
  for (const g of map.segs) if (node.contains(g.node) || (node.compareDocumentPosition(g.node) & Node.DOCUMENT_POSITION_PRECEDING)) best = g.e;
  return best;
}

const hasHighlights = typeof CSS !== 'undefined' && 'highlights' in CSS;

export class Editor extends EventTarget {
  constructor() {
    super();
    this.version = 0;
    this.map = { text: '', segs: [] };
    this.body = h('div', { class: 'body', contenteditable: 'true', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Chapter text', 'data-ph': 'Start writing…' });
    document.execCommand('defaultParagraphSeparator', false, 'p');
    this.scan = debounce(() => this.scanNow(), 350);
    this.bind();
  }

  setHtml(html) {
    this.body.innerHTML = html && html.trim() ? html : '<p><br></p>';
    this.ensureIds();
    this.refreshEmpty();
    this.version++;
    this.scanNow();
  }
  getHtml() {
    const c = this.body.cloneNode(true);
    stripUi(c);
    c.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
    c.querySelectorAll('[class=""]').forEach(n => n.removeAttribute('class'));
    return c.innerHTML;
  }
  text() { return buildMap(this.body).text; }
  focus() { this.body.focus({ preventScroll: true }); }
  refreshEmpty() {
    const empty = this.body.children.length <= 1 && !this.body.textContent.trim() && !this.body.querySelector('img,table,hr');
    this.body.classList.toggle('is-empty', empty);
  }
  ensureIds() {
    const seen = new Set();
    for (const el of this.body.children) {
      let id = el.getAttribute('data-id');
      if (!id || seen.has(id)) { id = uid(); el.setAttribute('data-id', id); }
      seen.add(id);
    }
    if (!this.body.children.length) this.body.innerHTML = '<p data-id="' + uid() + '"><br></p>';
  }

  bind() {
    const b = this.body;
    b.addEventListener('input', (e) => {
      this.version++;
      this.ensureIds();
      this.refreshEmpty();
      this.clearGhost();
      this.dispatchEvent(new CustomEvent('change', { detail: { data: e.data, type: e.inputType } }));
      this.scan();
      if (!e.inputType || /^(delete|history|format)/.test(e.inputType)) return;
      this.autocorrect(e);
    });
    // Undoing a correction right away tells us the writer did not want it.
    b.addEventListener('beforeinput', (e) => {
      const f = this.lastFix;
      if (e.inputType === 'historyUndo' && f && Date.now() - f.at < 6000) { this.lastFix = null; this.dispatchEvent(new CustomEvent('undofix', { detail: f })); }
    });
    b.addEventListener('paste', async (e) => {
      e.preventDefault();
      const cd = e.clipboardData;
      const html = cd.getData('text/html'), txt = cd.getData('text/plain');
      let out;
      try { out = html ? await core('clean_html', { html }) : null; } catch { out = null; }
      if (!out) out = txt.split(/\r?\n/).map(l => `<p>${l ? esc(l) : '<br>'}</p>`).join('');
      document.execCommand('insertHTML', false, out);
    });
    b.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) e.preventDefault(); });
    document.addEventListener('selectionchange', () => { if (this.hasSelection()) this.dispatchEvent(new CustomEvent('caret')); });
  }
  hasSelection() { const s = getSelection(); return s.rangeCount && this.body.contains(s.anchorNode); }

  // --- live autocorrect -------------------------------------------------
  blockAtCaret() {
    const s = getSelection();
    if (!s.rangeCount || !s.isCollapsed) return null;
    let n = s.anchorNode;
    while (n && n !== this.body) { if (n.nodeType === 1 && LINE.has(n.tagName)) return n; n = n.parentNode; }
    return null;
  }
  async autocorrect(e) {
    if (e.isComposing && !/\s$/.test(e.data || '')) return;
    const blk = this.blockAtCaret();
    if (!blk) return;
    const s = getSelection();
    const map = buildMap(blk);
    const caret = offsetOf(map, s.anchorNode, s.anchorOffset);
    if (caret == null || caret < 1) return;
    const before = map.text.slice(0, caret);
    if (!BOUNDARY.test(before.slice(-1))) return;
    let fix = expandAt(before, S.settings.snippets);
    const isSnippet = !!fix;
    if (!fix) try { fix = await core('live_fix', { before, opts: acOpts(), extra: knownWords() }); } catch { return; }
    if (!fix) return;
    // The user may have kept typing while the core answered. The edit still applies
    // if everything up to its end is unchanged and the caret is past it; the caret then shifts by the delta.
    const s2 = getSelection();
    if (!s2.rangeCount || !blk.isConnected || !s2.isCollapsed || !(blk === s2.anchorNode || blk.contains(s2.anchorNode))) return;
    const map2 = buildMap(blk);
    const now = offsetOf(map2, s2.anchorNode, s2.anchorOffset);
    if (now == null || now < fix.to || map2.text.slice(0, fix.to) !== before.slice(0, fix.to)) return;
    const r = makeRange(map2, fix.from, fix.to);
    if (!r) return;
    s2.removeAllRanges(); s2.addRange(r);
    const original = map2.text.slice(fix.from, fix.to);
    document.execCommand('insertText', false, fix.text);
    this.setCaretIn(blk, now + fix.text.length - (fix.to - fix.from));
    this.lastFix = isSnippet ? null : { from: original, to: fix.text, at: Date.now() };
  }
  // --- ghost text, sentence helpers, findings ------------------------------
  setGhost(text) {
    this.clearGhost();
    const blk = this.blockAtCaret();
    if (!blk || !text) return false;
    blk.setAttribute('data-ghost', stripMarks(text));
    this.ghost = { text, blk };
    return true;
  }
  clearGhost() {
    if (this.ghost) { this.ghost.blk.removeAttribute('data-ghost'); this.ghost = null; }
  }
  /** The sentence just finished before the caret (caret must sit after the space that follows it). */
  lastSentence() {
    const blk = this.blockAtCaret();
    if (!blk) return null;
    const map = buildMap(blk), sel = getSelection();
    const caret = offsetOf(map, sel.anchorNode, sel.anchorOffset);
    if (caret == null) return null;
    const before = map.text.slice(0, caret);
    const trimmed = before.replace(/\s+$/, '');
    if (trimmed.length === before.length || !/[.!?…]["”’')\]]*$/.test(trimmed)) return null;
    const head = trimmed.slice(0, -1);
    let start = 0, m;
    const re = /[.!?…]+["”’')\]]*\s+/g;
    while ((m = re.exec(head))) start = m.index + m[0].length;
    const text = trimmed.slice(start);
    return text.length >= 12 && text.length <= 500 ? { blk, s: start, e: trimmed.length, text } : null;
  }
  /** True when the range holds inline formatting that a plain-text replacement would erase. */
  hasInlineFormat(blk, s, e) {
    const r = makeRange(buildMap(blk), s, e);
    return !r || !!r.cloneContents().querySelector('b,i,u,s,strong,em,span,a,sup,sub,font,strike,img');
  }
  /** Replace text inside one block and keep the caret where the person was typing. */
  replaceIn(blk, s, e, text) {
    const sel = getSelection(), map = buildMap(blk);
    const caret = sel.rangeCount && blk.contains(sel.anchorNode) ? offsetOf(map, sel.anchorNode, sel.anchorOffset) : null;
    const r = makeRange(map, s, e);
    if (!r) return false;
    sel.removeAllRanges(); sel.addRange(r);
    const plain = stripMarks(text);
    if (hasMarks(text)) document.execCommand('insertHTML', false, marksToHtml(text)); else document.execCommand('insertText', false, text);
    if (caret != null && caret >= e) this.setCaretIn(blk, caret + plain.length - (e - s));
    return true;
  }
  /** Underline findings in the text and put a dot in the margin of each affected paragraph. */
  paintFindings(list) {
    this.body.querySelectorAll('[data-warn]').forEach(n => n.removeAttribute('data-warn'));
    const map = this.map || (this.map = buildMap(this.body));
    const found = [];
    this.warnRanges = [];
    for (const f of list) {
      const t = (f.quote || '').trim();
      if (t.length < 6) continue;
      const i = map.text.indexOf(t);
      if (i < 0) continue;
      found.push({ s: i, e: i + t.length });
      this.warnRanges.push({ s: i, e: i + t.length, f });
      const loc = locate(map, i, false);
      let n = loc?.[0];
      while (n && n.parentNode !== this.body) n = n.parentNode;
      if (n?.nodeType === 1) {
        const lvl = f.level === 'error' ? 'error' : f.level === 'info' ? 'info' : 'warn', cur = n.getAttribute('data-warn');
        if (!cur || lvl === 'error' || (lvl === 'warn' && cur === 'info')) n.setAttribute('data-warn', lvl);
      }
    }
    this.paint('hy-story', found);
  }
  caretAtOrAfter(blk, off) {
    const s = getSelection();
    if (!s.rangeCount || !blk.contains(s.anchorNode)) return true;
    const o = offsetOf(buildMap(blk), s.anchorNode, s.anchorOffset);
    return o == null || o >= off;
  }
  findingAt(off) { return this.warnRanges?.find(r => off >= r.s && off <= r.e)?.f; }

  setCaretIn(blk, off) {
    const map = buildMap(blk);
    const loc = locate(map, off, false) || (map.segs.length ? null : [blk, 0]);
    if (!loc) return;
    const r = new Range();
    r.setStart(...(off >= map.text.length && map.segs.length ? [map.segs.at(-1).node, map.segs.at(-1).node.data.length] : loc)); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }

  // --- caret & selection helpers -----------------------------------------
  caretOffset() {
    const s = getSelection();
    if (!this.hasSelection()) return null;
    this.map = buildMap(this.body);
    return offsetOf(this.map, s.anchorNode, s.anchorOffset);
  }
  selectionText() { return this.hasSelection() ? getSelection().toString() : ''; }
  /** The chapter text (or a slice of it) with *asterisks* around italics, for the AI. Same offsets as `text()` before marking. */
  marked(from = 0, to) {
    const map = buildMap(this.body);
    return markItalics(map.text, italicRanges(map, this.body), from, to ?? map.text.length);
  }
  markedBeforeCaret(max = 4000) {
    const off = this.caretOffset(), end = off == null ? this.text().length : off;
    return this.marked(Math.max(0, end - max), end);
  }
  /** True when the text in [s, e) is mostly italic: a character's direct thought. */
  isThought(s, e) {
    const map = buildMap(this.body);
    return italicShare(map.text, italicRanges(map, this.body), s, e) >= 0.6;
  }
  /** Insert AI-written text at the caret; *asterisks* become real italics. */
  insertMarked(text) {
    this.focus();
    if (hasMarks(text)) document.execCommand('insertHTML', false, marksToHtml(text));
    else document.execCommand('insertText', false, text);
  }
  textBeforeCaret(max = 4000) {
    const off = this.caretOffset();
    if (off == null) return this.text().slice(-max);
    return this.map.text.slice(Math.max(0, off - max), off);
  }
  atParagraphEnd() {
    const blk = this.blockAtCaret();
    if (!blk) return false;
    const map = buildMap(blk), s = getSelection();
    const off = offsetOf(map, s.anchorNode, s.anchorOffset);
    return off != null && map.text.slice(off).trim() === '';
  }
  /** Replace a range of the chapter text with new text (undoable). */
  replace(s, e, text) {
    const map = buildMap(this.body);
    const r = makeRange(map, s, e);
    if (!r) return false;
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    if (hasMarks(text)) document.execCommand('insertHTML', false, marksToHtml(text)); else document.execCommand('insertText', false, text);
    return true;
  }
  insertAtCaret(text) {
    this.focus();
    document.execCommand('insertText', false, text);
  }
  select(s, e, scroll = true) {
    const r = makeRange(buildMap(this.body), s, e);
    if (!r) return;
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    if (scroll) r.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // --- formatting --------------------------------------------------------
  exec(cmd, val) {
    this.focus();
    document.execCommand('styleWithCSS', false, cmd === 'foreColor' || cmd === 'hiliteColor' || cmd === 'fontName');
    document.execCommand(cmd, false, val);
    this.afterFormat();
  }
  afterFormat() { this.version++; this.dispatchEvent(new CustomEvent('change')); this.dispatchEvent(new CustomEvent('caret')); }
  block(tag) { this.exec('formatBlock', tag); }
  fontSize(pt) {
    this.focus();
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    this.body.querySelectorAll('font[size="7"]').forEach(f => {
      const span = document.createElement('span');
      span.style.fontSize = pt + 'pt';
      span.innerHTML = f.innerHTML;
      f.replaceWith(span);
    });
    this.afterFormat();
  }
  formatState() {
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    let block = 'p';
    try { block = (document.queryCommandValue('formatBlock') || 'p').toLowerCase(); } catch {}
    return { bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'), ul: q('insertUnorderedList'), ol: q('insertOrderedList'),
      left: q('justifyLeft'), center: q('justifyCenter'), right: q('justifyRight'), justify: q('justifyFull'), sup: q('superscript'), sub: q('subscript'), block };
  }
  insertHtml(html) { this.focus(); document.execCommand('insertHTML', false, html); this.afterFormat(); }
  insertTable(rows, cols) {
    const cell = '<td><br></td>';
    this.insertHtml(`<table><tbody>${('<tr>' + cell.repeat(cols) + '</tr>').repeat(rows)}</tbody></table><p><br></p>`);
  }
  tableAction(act) {
    const s = getSelection();
    let td = s.anchorNode; while (td && td !== this.body && !/^T[DH]$/.test(td.tagName || '')) td = td.parentNode;
    if (!td || td === this.body) return false;
    const tr = td.parentElement, table = td.closest('table'), idx = [...tr.children].indexOf(td);
    const blank = () => { const c = document.createElement('td'); c.innerHTML = '<br>'; return c; };
    if (act === 'row+') tr.after(Object.assign(document.createElement('tr'), { innerHTML: '<td><br></td>'.repeat(tr.children.length) }));
    if (act === 'col+') table.querySelectorAll('tr').forEach(r => r.children[idx]?.after(blank()));
    if (act === 'row-' && table.rows.length > 1) tr.remove();
    if (act === 'col-' && tr.children.length > 1) table.querySelectorAll('tr').forEach(r => r.children[idx]?.remove());
    if (act === 'table-') table.remove();
    this.afterFormat();
    return true;
  }
  inTable() { const s = getSelection(); return !!(s.anchorNode && this.body.contains(s.anchorNode) && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement)?.closest('td,th')); }
  async insertImage(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / bmp.width);
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    this.insertHtml(`<p><img src="${c.toDataURL('image/jpeg', 0.85)}" width="${Math.min(c.width, 640)}"></p>`);
  }

  // --- highlights & scanning ----------------------------------------------
  paint(name, items) {
    if (!hasHighlights) return;
    const hl = new Highlight();
    for (const i of items) { const r = makeRange(this.map, i.s, i.e); if (r) hl.add(r); }
    CSS.highlights.set(name, hl);
  }
  paintQuotes(name, quotes) {
    const found = [];
    for (const q of quotes) { const t = (q || '').trim(); if (t.length < 6) continue; const i = this.map.text.indexOf(t); if (i >= 0) found.push({ s: i, e: i + t.length }); }
    this.paint(name, found);
  }
  async scanNow() {
    const v = this.version;
    this.map = buildMap(this.body);
    const text = this.map.text;
    const out = { spell: [], style: [], stats: null, text };
    try {
      const jobs = [core('stats', { text })];
      jobs.push(S.settings.spell ? core('spell_check', { text, extra: knownWords() }) : []);
      jobs.push(S.settings.style ? core('analyze', { text }) : []);
      [out.stats, out.spell, out.style] = await Promise.all(jobs);
    } catch (err) { console.warn('scan failed', err); return; }
    if (v !== this.version) return;
    this.paint('hy-spell', out.spell);
    this.paint('hy-style', out.style);
    this.issues = out;
    this.dispatchEvent(new CustomEvent('scan', { detail: out }));
  }

  // --- find & replace -------------------------------------------------------
  find(query, { matchCase = false } = {}) {
    this.map = buildMap(this.body);
    const hits = [];
    if (query) {
      const hay = matchCase ? this.map.text : this.map.text.toLowerCase();
      const needle = matchCase ? query : query.toLowerCase();
      for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) hits.push({ s: i, e: i + needle.length });
    }
    this.hits = hits;
    this.paint('hy-find', hits);
    return hits;
  }
  focusHit(i) {
    const hit = this.hits?.[i];
    if (!hit) return;
    if (hasHighlights) { const hl = new Highlight(); const r = makeRange(this.map, hit.s, hit.e); if (r) hl.add(r); CSS.highlights.set('hy-find-on', hl); }
    const r = makeRange(this.map, hit.s, hit.e);
    r?.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  /** Select the whole paragraph the caret is in. Returns false when the caret is not in one. */
  selectBlock() {
    const blk = this.blockAtCaret();
    if (!blk || !blk.textContent.trim()) return false;
    const r = document.createRange(); r.selectNodeContents(blk);
    const g = getSelection(); g.removeAllRanges(); g.addRange(r);
    this.dispatchEvent(new CustomEvent('caret'));
    return true;
  }
  /** Scroll to the block at `index` and put the caret at its start. */
  jumpToBlock(index) {
    const el = this.body.children[Math.max(0, Math.min(index, this.body.children.length - 1))];
    if (!el) return;
    this.focus();
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(true);
    const g = getSelection(); g.removeAllRanges(); g.addRange(r);
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  clearFind() { if (hasHighlights) { CSS.highlights.delete('hy-find'); CSS.highlights.delete('hy-find-on'); } this.hits = []; }
  replaceHit(i, text) { const hit = this.hits?.[i]; return hit ? this.replace(hit.s, hit.e, text) : false; }
  replaceAll(query, text, opts) {
    const hits = this.find(query, opts);
    for (const hit of [...hits].reverse()) this.replace(hit.s, hit.e, text);
    return hits.length;
  }

  // --- whole-text auto format -------------------------------------------------
  async autoFormat() {
    const walker = document.createTreeWalker(this.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    const extra = knownWords();
    let changed = 0;
    // Format paragraph by paragraph so inline styling survives.
    const blocks = [...this.body.querySelectorAll('p,h1,h2,h3,li,blockquote,td')].filter(b => !b.querySelector('p,li,blockquote'));
    for (const blk of blocks) {
      const map = buildMap(blk);
      if (!map.text.trim()) continue;
      const out = await core('autoformat', { text: map.text.replace(/\n$/, ''), opts: acOpts(), extra });
      if (out === map.text.replace(/\n$/, '')) continue;
      if (blk.querySelector('b,i,u,s,a,span,font,sup,sub,img')) {
        // Styled paragraph: patch text nodes one at a time (keeps bold/italic runs).
        for (const seg of map.segs) {
          const prefix = map.text.slice(0, seg.s);
          const piece = await core('autoformat', { text: prefix + seg.node.data, opts: acOpts(), extra });
          const base = await core('autoformat', { text: prefix, opts: acOpts(), extra });
          const add = piece.startsWith(base) ? piece.slice(base.length) : null;
          if (add != null && add !== seg.node.data) { seg.node.data = add; changed++; }
        }
      } else {
        const r = document.createRange(); r.selectNodeContents(blk);
        const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
        document.execCommand('insertText', false, out);
        changed++;
      }
    }
    this.version++;
    this.dispatchEvent(new CustomEvent('change'));
    this.scanNow();
    return changed;
  }

  // --- collaboration helpers ----------------------------------------------
  paras() {
    this.ensureIds();
    return [...this.body.children].map(el => {
      const c = el.cloneNode(true); c.removeAttribute('data-id'); stripUi(c);
      c.querySelectorAll('[data-id]').forEach(n => n.removeAttribute('data-id'));
      return { id: el.getAttribute('data-id'), h: c.outerHTML };
    });
  }
  /** Apply merged paragraphs from the relay while keeping the caret where it was. */
  applyParas(paras) {
    const sel = getSelection();
    let anchorId = null, off = 0;
    if (this.hasSelection()) {
      let n = sel.anchorNode; while (n && n.parentNode !== this.body) n = n.parentNode;
      if (n) { anchorId = n.getAttribute('data-id'); off = offsetOf(buildMap(n), sel.anchorNode, sel.anchorOffset) ?? 0; }
    }
    const existing = new Map([...this.body.children].map(el => [el.getAttribute('data-id'), el]));
    const tpl = document.createElement('template');
    const keep = new Set(paras.map(p => p.id));
    let prev = null;
    for (const p of paras) {
      let el = existing.get(p.id);
      const cur = el ? (() => { const c = el.cloneNode(true); c.removeAttribute('data-id'); stripUi(c); return c.outerHTML; })() : null;
      if (!el || cur !== p.h) {
        tpl.innerHTML = p.h;
        const fresh = tpl.content.firstElementChild;
        if (!fresh) continue;
        fresh.setAttribute('data-id', p.id);
        if (el) el.replaceWith(fresh); else (prev ? prev.after(fresh) : this.body.prepend(fresh));
        el = fresh;
      }
      if (prev && el.previousElementSibling !== prev) prev.after(el);
      prev = el;
    }
    for (const [id, el] of existing) if (!keep.has(id)) el.remove();
    this.refreshEmpty();
    if (anchorId) { const el = this.body.querySelector(`[data-id="${anchorId}"]`); if (el) { this.setCaretIn(el, off); } }
    this.version++;
    this.scan();
  }
}
