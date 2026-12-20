// The writing screen.
import { core } from './bridge.js';
import { Editor, buildMap, offsetOf } from './editor.js';
import { h, ic, icon, iconBtn, btn, sheet, menu, toast, field, input, textarea, seg, fmt, bars, confirmSheet, debounce } from './lib.js';
import { S, on, emit, touch, chapter, addChapter, moveChapter, deleteChapter, bookWords, logWords, snapshot, knownWords, saveSettings, writtenToday } from './state.js';
import { aiReady, ask, findings, setFindings, localContinuity, storyCheck, allFindings, onFindings } from './ai.js';
import { startSync, stopSync, syncInfo, startHosting, randomRoom } from './collab.js';
import { isNative } from './bridge.js';

export const countWords = (t) => t.split(/[\s\u2014]+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const SWATCH = ['#000000', '#5b5b5b', '#9e9e9e', '#ffffff', '#c92a2a', '#e8590c', '#f08c00', '#2f9e44', '#1971c2', '#6741d9', '#c2255c', '#0b7285'];

export function createWrite(go) {
  const ed = new Editor();
  const title = h('input', { class: 'chapter-title', placeholder: 'Chapter title', 'aria-label': 'Chapter title', enterkeyhint: 'next', onInput: () => { chapter().title = title.value; touch(); renderBar(); }, onKeydown: e => { if (e.key === 'Enter') { e.preventDefault(); ed.focus(); } } });
  const page = h('div', { class: 'page' }, title, ed.body);
  const desk = h('div', { class: 'desk' }, page);
  const barEl = h('div', { class: 'appbar' });
  const findEl = h('div', { class: 'findbar hide' });
  const assistEl = h('div', { class: 'assist' });
  const toolsEl = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Formatting' });
  const leftEl = h('aside', { class: 'side left' });
  const rightEl = h('aside', { class: 'side' });
  const view = h('div', { class: 'shell' }, leftEl, h('div', { class: 'main' }, barEl, findEl, desk, assistEl, toolsEl), rightEl);
  view.classList.add('write-root');

  let state = { options: [], thinking: false, hint: false, spell: 0, style: 0, sel: '', stats: null };
  let sugSeq = 0, lastCheck = 0, checkDirty = false;

  function renderAll() { renderBar(); renderAssist(); renderSide(); }

  // ---- chapter loading & saving --------------------------------------------------
  let loaded = null; // id of the chapter the editor currently holds
  function load(id) {
    flush();
    stopSync();
    S.chapterId = id;
    loaded = id;
    const c = chapter();
    title.value = c.title;
    ed.setHtml(c.html);
    desk.scrollTop = 0;
    state.options = [];
    renderAll();
  }
  const save = debounce(() => flush(), 600);
  function flush() {
    const c = loaded && S.book?.chapters.find(x => x.id === loaded);
    if (!c) return;
    const html = ed.getHtml();
    if (html === c.html && c.text) return;
    c.html = html;
    c.text = ed.text();
    c.words = countWords(c.text);
    logWords();
    const b = S.book;
    if (!b.versions[0] || Date.now() - b.versions[0].at > 30 * 60e3) snapshot(b, 'Auto save'); else touch();
    renderBar();
  }
  ed.addEventListener('change', () => { save(); state.options = []; checkDirty = true; liveSoon(); renderAssist(); });
  ed.addEventListener('scan', (e) => {
    const d = e.detail;
    state.spell = d.spell.length; state.style = d.style.length; state.stats = d.stats;
    const c = chapter(); c.text = d.text; c.words = countWords(d.text);
    contSoon();
    renderAssist(); renderBar(); renderSide();
  });
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.hidden && flush());

  // ---- app bar -----------------------------------------------------------------------
  function renderBar() {
    const c = chapter(); if (!c) return;
    const words = c.words || 0, total = bookWords(S.book);
    const sync = syncInfo();
    barEl.replaceChildren(
      iconBtn('back', 'Library', () => { flush(); stopSync(); go('library'); }),
      h('div', { class: 'title' }, c.title || 'Untitled chapter', h('small', {}, `${S.book.title} · ${fmt(words)} words`)),
      sync && h('button', { class: 'chip sl on', 'aria-label': 'Collaboration', onClick: collabSheet }, ic('people'), String((sync.peers?.length || 0) + 1)),
      iconBtn('search', 'Find and replace', toggleFind),
      iconBtn('menu', 'Chapters', chaptersSheet, { class: 'icon-btn sl chapters-btn' }),
      iconBtn('more', 'More', moreMenu));
    document.title = `${c.title || 'Untitled'} · HyPen`;
  }
  const mq = matchMedia('(min-width: 1180px)');
  const syncMq = () => view.querySelectorAll('.chapters-btn').forEach(b => b.classList.toggle('hide', mq.matches));
  mq.addEventListener('change', () => { syncMq(); renderSide(); });

  function moreMenu() {
    menu([
      { icon: 'wand', label: 'Auto format chapter', sub: 'Quotes, dashes, spacing, capitals', onSelect: async () => { const n = await ed.autoFormat(); toast(n ? 'Chapter formatted.' : 'Nothing to fix.'); } },
      { icon: 'ai', label: 'Check story now', sub: aiReady() ? 'Look for plot holes and contradictions' : 'Needs an AI key in Settings', onSelect: runCheck },
      { icon: 'people', label: 'Collaborate', sub: 'Write with others live', onSelect: collabSheet },
      { icon: 'file', label: 'Version history', onSelect: historySheet },
      { icon: 'edit', label: 'Chapter notes', onSelect: notesSheet },
      { icon: 'settings', label: 'Settings', onSelect: () => go('settings') },
    ]);
  }

  // ---- toolbar --------------------------------------------------------------------------
  const tb = (label, ico, fn, text) => {
    const b = h('button', { class: 'icon-btn sl', 'aria-label': label, title: label, 'data-t': label, html: text || icon(ico) });
    b.addEventListener('pointerdown', e => e.preventDefault()); // keep the keyboard and selection
    b.addEventListener('click', () => { fn(); });
    return b;
  };
  const sep = () => h('span', { class: 'sep' });
  const T = {
    undo: tb('Undo', 'undo', () => ed.exec('undo')), redo: tb('Redo', 'redo', () => ed.exec('redo')),
    bold: tb('Bold', null, () => ed.exec('bold'), '<b>B</b>'), italic: tb('Italic', null, () => ed.exec('italic'), '<i>I</i>'),
    underline: tb('Underline', null, () => ed.exec('underline'), '<u>U</u>'), strike: tb('Strikethrough', null, () => ed.exec('strikeThrough'), '<s>S</s>'),
    style: tb('Text style', null, formatSheet, '<span style="font:600 17px var(--sans)">Aa</span>'),
    color: tb('Text colour', 'color', () => colorSheet('foreColor')), mark: tb('Highlight', 'mark', () => colorSheet('hiliteColor')),
    ul: tb('Bulleted list', 'ul', () => ed.exec('insertUnorderedList')), ol: tb('Numbered list', 'ol', () => ed.exec('insertOrderedList')),
    quote: tb('Quote', 'quote', () => ed.block(ed.formatState().block === 'blockquote' ? 'p' : 'blockquote')),
    link: tb('Link', 'link', linkSheet), image: tb('Image', 'image', pickImage), table: tb('Table', 'table', tableSheet),
    brk: tb('Page break', 'pagebreak', () => ed.insertHtml('<hr class="page-break"><p><br></p>')), clear: tb('Clear formatting', 'clear', () => { ed.exec('removeFormat'); ed.block('p'); }),
  };
  toolsEl.append(T.undo, T.redo, sep(), T.bold, T.italic, T.underline, T.strike, sep(), T.style, T.color, T.mark, sep(), T.ul, T.ol, T.quote, sep(), T.link, T.image, T.table, T.brk, T.clear);
  ed.addEventListener('caret', debounce(() => {
    const f = ed.formatState();
    for (const [k, v] of Object.entries({ bold: f.bold, italic: f.italic, underline: f.underline, strike: f.strike, ul: f.ul, ol: f.ol, quote: f.block === 'blockquote' })) T[k].setAttribute('aria-pressed', String(!!v));
    const sel = ed.selectionText();
    if (sel !== state.sel) { state.sel = sel; renderAssist(); }
  }, 120));

  function formatSheet() {
    const f = ed.formatState();
    const blocks = [['p', 'Body', 'Normal text'], ['h1', 'Heading', 'Part title'], ['h2', 'Heading 2', 'Scene title'], ['h3', 'Heading 3', 'Small heading'], ['blockquote', 'Quote', 'Set apart']];
    const fonts = ['Georgia', 'Palatino', 'Times New Roman', 'Arial', 'Verdana', 'Courier New'];
    const sizes = [10, 11, 12, 14, 16, 18, 24, 32];
    const s = sheet({ title: 'Text style', body: h('div', { class: 'stack' },
      h('div', { class: 'fmt-grid' }, blocks.map(([t, l, d]) => h('button', { class: `fmt sl`, 'aria-pressed': String(f.block === t), style: f.block === t ? { background: 'var(--primary-c)' } : null, onClick: () => { s.close(); ed.block(t); } }, h('b', {}, l), h('span', {}, d)))),
      h('div', { class: 't-label muted' }, 'Alignment'),
      h('div', { class: 'row wrap' }, [['left', 'justifyLeft'], ['center', 'justifyCenter'], ['right', 'justifyRight'], ['justify', 'justifyFull']].map(([i, c]) => iconBtn(i, 'Align ' + i, () => { ed.exec(c); s.close(); }, { 'aria-pressed': String(f[i]) })),
        iconBtn('sup', 'Superscript', () => { ed.exec('superscript'); s.close(); }, { 'aria-pressed': String(f.sup) }), iconBtn('sub', 'Subscript', () => { ed.exec('subscript'); s.close(); }, { 'aria-pressed': String(f.sub) })),
      h('div', { class: 't-label muted' }, 'Font'),
      h('div', { class: 'row wrap' }, fonts.map(n => h('button', { class: 'chip sl', style: { fontFamily: n }, onClick: () => { ed.exec('fontName', n); s.close(); } }, n))),
      h('div', { class: 't-label muted' }, 'Size (pt)'),
      h('div', { class: 'row wrap' }, sizes.map(n => h('button', { class: 'chip sl', onClick: () => { ed.fontSize(n); s.close(); } }, String(n)))),
    ) });
  }
  function colorSheet(cmd) {
    const s = sheet({ title: cmd === 'foreColor' ? 'Text colour' : 'Highlight', body: h('div', { class: 'stack' },
      h('div', { class: 'swatches' }, SWATCH.map(c => h('button', { class: 'swatch', 'aria-label': c, style: { background: c }, onClick: () => { s.close(); ed.exec(cmd, c); } }))),
      cmd === 'hiliteColor' && btn('Remove highlight', () => { s.close(); ed.exec('hiliteColor', 'transparent'); }, 'text')) });
  }
  function linkSheet() {
    const sel = getSelection(); const saved = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const url = input({ type: 'url', placeholder: 'https://', inputmode: 'url', autocapitalize: 'off' });
    const s = sheet({ title: 'Link', body: field('Web address', url), actions: (close) => [btn('Cancel', close, 'text'), btn('Add link', () => {
      let v = url.value.trim(); if (!v) return close();
      if (!/^(https?:|mailto:)/i.test(v)) v = 'https://' + v;
      close(); ed.focus(); if (saved) { const g = getSelection(); g.removeAllRanges(); g.addRange(saved); }
      if (saved?.collapsed) ed.insertHtml(`<a href="${v}">${v}</a>`); else ed.exec('createLink', v);
    })] });
    setTimeout(() => url.focus(), 50);
  }
  function pickImage() {
    const f = h('input', { type: 'file', accept: 'image/*', onChange: async () => { if (f.files[0]) { try { await ed.insertImage(f.files[0]); } catch { toast('That image could not be opened.'); } } } });
    f.click();
  }
  function tableSheet() {
    if (ed.inTable()) {
      const s = sheet({ title: 'Table', cls: 'menu-sheet', body: h('div', { class: 'list' }, [['row+', 'Add row below'], ['col+', 'Add column right'], ['row-', 'Delete row'], ['col-', 'Delete column'], ['table-', 'Delete table']].map(([a, l]) => h('button', { class: 'li sl', onClick: () => { s.close(); ed.tableAction(a); } }, l))) });
      return;
    }
    let r = 3, c = 3;
    const mk = (label, get, set) => { const n = h('b', { class: 't-title-m' }, String(get())); return field(label, h('div', { class: 'row' }, iconBtn('down', 'Less', () => { set(Math.max(1, get() - 1)); n.textContent = get(); }), n, iconBtn('up', 'More', () => { set(Math.min(12, get() + 1)); n.textContent = get(); }))); };
    sheet({ title: 'Insert table', body: h('div', {}, mk('Rows', () => r, v => r = v), mk('Columns', () => c, v => c = v)), actions: (close) => [btn('Cancel', close, 'text'), btn('Insert', () => { close(); ed.insertTable(r, c); })] });
  }

  // ---- find & replace -------------------------------------------------------------------
  let hit = 0;
  function toggleFind() {
    if (!findEl.classList.contains('hide')) { findEl.classList.add('hide'); ed.clearFind(); return; }
    const q = h('input', { type: 'search', placeholder: 'Find', 'aria-label': 'Find', enterkeyhint: 'search' });
    const r = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with' });
    const count = h('span', { class: 't-small muted' }, '');
    const run = () => { const hits = ed.find(q.value); hit = 0; count.textContent = q.value ? (hits.length ? `1 of ${hits.length}` : 'No matches') : ''; if (hits.length) ed.focusHit(0); };
    const step = (d) => { const n = ed.hits?.length; if (!n) return; hit = (hit + d + n) % n; count.textContent = `${hit + 1} of ${n}`; ed.focusHit(hit); };
    q.addEventListener('input', run);
    q.addEventListener('keydown', e => e.key === 'Enter' && step(e.shiftKey ? -1 : 1));
    findEl.replaceChildren(q, count, iconBtn('up', 'Previous', () => step(-1)), iconBtn('down', 'Next', () => step(1)), r,
      btn('Replace', () => { if (ed.replaceHit(hit, r.value)) { run(); } }, 'tonal'), btn('All', () => { const n = ed.replaceAll(q.value, r.value); run(); toast(`Replaced ${n}.`); }, 'tonal'),
      iconBtn('close', 'Close find', toggleFind));
    findEl.classList.remove('hide');
    q.focus();
  }

  // ---- chapters -----------------------------------------------------------------------
  function chapterList(afterPick) {
    const wrap = h('div', { class: 'list' });
    const draw = () => {
      wrap.replaceChildren(...S.book.chapters.map((c, i) => h('div', { class: `li ${c.id === S.chapterId ? 'sel' : ''}`, style: { padding: '4px 4px 4px 16px' } },
        h('button', { class: 'grow sl', style: { textAlign: 'left', padding: '8px 0', minHeight: '48px' }, onClick: () => { load(c.id); afterPick?.(); } }, c.title || 'Untitled chapter', h('div', { class: 'sub' }, `${fmt(c.words)} words`)),
        iconBtn('more', 'Chapter options', () => menu([
          { icon: 'edit', label: 'Rename', onSelect: () => renameSheet(c, draw) },
          { icon: 'up2', label: 'Move up', onSelect: () => { moveChapter(S.book, c.id, -1); draw(); } },
          { icon: 'down2', label: 'Move down', onSelect: () => { moveChapter(S.book, c.id, 1); draw(); } },
          S.book.chapters.length > 1 && { icon: 'trash', label: 'Delete chapter', danger: true, onSelect: async () => { if (await confirmSheet('Delete this chapter?', `“${c.title}” and its ${fmt(c.words)} words will be removed.`)) { const was = S.chapterId === c.id; deleteChapter(S.book, c.id); if (was) load(S.chapterId); draw(); renderSide(); } } },
        ], c.title)))));
      wrap.append(h('div', { style: { padding: '8px 16px' } }, btn('New chapter', () => { flush(); const c = addChapter(S.book, '', S.chapterId); load(c.id); afterPick?.(); }, 'tonal', 'add')));
    };
    draw();
    return wrap;
  }
  function renameSheet(c, done) {
    const t = input({ value: c.title }); 
    sheet({ title: 'Rename chapter', body: field('Title', t), actions: (close) => [btn('Cancel', close, 'text'), btn('Save', () => { c.title = t.value; touch(); close(); if (c.id === S.chapterId) title.value = c.title; renderBar(); done?.(); })] });
  }
  function chaptersSheet() { const s = sheet({ title: 'Chapters', body: chapterList(() => s.close()) }); }

  function notesSheet() {
    const c = chapter(); const t = textarea({ value: c.notes || '', placeholder: 'Plans, reminders, things to fix later. Never exported.' });
    sheet({ title: 'Chapter notes', body: field('Notes', t), actions: (close) => [btn('Cancel', close, 'text'), btn('Save', () => { c.notes = t.value; touch(); close(); })] });
  }
  function historySheet() {
    flush();
    const b = S.book;
    const body = h('div', { class: 'list' }, b.versions.length ? b.versions.map(v => h('button', { class: 'li sl', onClick: async () => {
      if (!(await confirmSheet('Restore this version?', 'Your current text is saved as a version first, so you can undo this.', 'Restore', false))) return;
      snapshot(b, 'Before restore');
      v.chapters.forEach(vc => { const c = b.chapters.find(x => x.id === vc.id); if (c) { c.html = vc.html; c.title = vc.title; c.words = vc.words; c.text = ''; } });
      touch(); load(S.chapterId); toast('Version restored.'); sh.close();
    } }, h('span', { class: 'grow' }, v.label, h('div', { class: 'sub' }, `${new Date(v.at).toLocaleString()} · ${fmt(v.chapters.reduce((n, c) => n + c.words, 0))} words`)))) : h('p', { class: 'muted' }, 'No versions yet. HyPen saves one every 30 minutes while you write.'));
    const sh = sheet({ title: 'Version history', body, actions: (close) => [btn('Save a version now', () => { snapshot(b, 'Manual save'); close(); toast('Version saved.'); }, 'tonal'), btn('Done', close, 'text')] });
  }

  // ---- assistant strip -------------------------------------------------------------------
  function renderAssist() {
    const left = h('div', { class: 'row grow', style: { overflowX: 'auto', scrollbarWidth: 'none', gap: '8px' } });
    const sel = state.sel;
    if (sel && sel.trim().length > 1) {
      const rw = (label, instruction) => h('button', { class: 'chip sl', onClick: () => rewrite(instruction) }, label);
      left.append(h('span', { class: 't-small muted', style: { flex: 'none' } }, 'Selected:'), rw('Fix grammar', 'Fix grammar and spelling only'), rw('Tighter', 'Make it tighter and cut filler'), rw('Vivid', 'Make it more vivid with concrete sensory detail'), rw('Expand', 'Expand with a little more detail'), h('button', { class: 'chip sl', onClick: customRewrite }, 'Custom…'));
    } else if (state.options.length) {
      left.append(...state.options.map(o => h('button', { class: 'chip suggest sl', onClick: () => acceptOption(o) }, o)));
    } else if (state.thinking) {
      left.append(h('span', { class: 'state' }, bars(), 'Thinking of what comes next…'));
    } else if (!aiReady()) {
      left.append(h('button', { class: 'state sl', style: { borderRadius: '8px', padding: '6px 8px' }, onClick: () => go('settings') }, ic('ai'), 'Add an AI key for live suggestions'));
    } else {
      const c = chapter();
      left.append(h('span', { class: 'state' }, ic('ai'), `Assistant is watching · ${fmt(c.words)} words`));
    }
    const worries = findings.ai.filter(f => f.level !== 'info').length + findings.local.length;
    assistEl.replaceChildren(left,
      h('button', { class: 'chip sl', 'aria-label': 'Open checks', onClick: issuesSheet, style: { flex: 'none' } }, ic('warn'),
        state.spell ? h('span', { class: 'badge err' }, String(state.spell)) : null, worries ? h('span', { class: 'badge warn' }, String(worries)) : null, !state.spell && !worries ? 'Clear' : null));
  }
  function acceptOption(o) {
    const before = ed.textBeforeCaret(2);
    ed.insertAtCaret((before && !/\s$/.test(before) ? ' ' : '') + o);
    state.options = []; renderAssist();
  }
  async function rewrite(instruction) {
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    const selection = ed.selectionText();
    const range = getSelection().getRangeAt(0).cloneRange();
    state.thinking = true; state.sel = ''; renderAssist();
    try {
      const r = await ask('rewrite', { instruction, selection, before: ed.textBeforeCaret(900) });
      state.thinking = false; renderAssist();
      const out = r.text.trim();
      sheet({ title: 'Suggested rewrite', body: h('div', { class: 'stack' }, h('div', { class: 'card outlined t-small muted' }, selection), h('div', { class: 'card', style: { fontFamily: 'var(--serif)', fontSize: '17px', lineHeight: 1.6 } }, out)),
        actions: (close) => [btn('Keep mine', close, 'text'), btn('Replace', () => { close(); ed.focus(); const g = getSelection(); g.removeAllRanges(); g.addRange(range); document.execCommand('insertText', false, out); })] });
    } catch (e) { state.thinking = false; renderAssist(); toast(e.message); }
  }
  function customRewrite() {
    const t = input({ placeholder: 'e.g. make it sound more tense' });
    const s = sheet({ title: 'Rewrite selection', body: field('Instruction', t), actions: (close) => [btn('Cancel', close, 'text'), btn('Rewrite', () => { close(); rewrite(t.value || 'Improve it'); })] });
    setTimeout(() => t.focus(), 50);
  }

  // live suggestions + story checks (only when an AI is configured)
  const liveSoon = debounce(async () => {
    const a = S.settings.ai;
    if (!aiReady() || !a.live || !ed.hasSelection() || !ed.atParagraphEnd() || document.hidden) return;
    const ctxText = ed.textBeforeCaret(3000);
    if (ctxText.trim().length < 60) return;
    const seq = ++sugSeq; state.thinking = true; renderAssist();
    try {
      const r = await ask('suggest', { before: ctxText });
      if (seq !== sugSeq) return;
      state.options = r.options; state.thinking = false;
    } catch (e) { if (seq === sugSeq) { state.thinking = false; if (!state.hint) { state.hint = true; toast(e.message); } } }
    renderAssist();
  }, 1600);
  const checkSoon = debounce(async () => {
    if (!aiReady() || !S.settings.ai.check || !checkDirty || Date.now() - lastCheck < 30000) return;
    checkDirty = false; lastCheck = Date.now();
    try {
      const list = await storyCheck({ live: true });
      ed.paintQuotes('hy-story', list.map(f => f.quote));
      const worst = list.find(f => f.level === 'error');
      if (worst) toast(worst.msg, { label: 'Review', onClick: issuesSheet });
    } catch { /* silent while writing */ }
    renderAssist();
  }, 12000);
  ed.addEventListener('change', checkSoon);
  async function runCheck() {
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    toast('Checking your story…');
    try { const list = await storyCheck({}); ed.paintQuotes('hy-story', list.map(f => f.quote)); toast(list.length ? `${list.length} thing${list.length > 1 ? 's' : ''} to look at.` : 'No problems found.', list.length ? { label: 'Review', onClick: issuesSheet } : null); } catch (e) { toast(e.message); }
    renderAssist();
  }
  const contSoon = debounce(async () => { await localContinuity(); ed.paintQuotes('hy-story', allFindings().filter(f => f.chapter === S.book.chapters.findIndex(c => c.id === S.chapterId)).map(f => f.quote)); renderAssist(); }, 3000);
  onFindings(renderAssist);

  // ---- issues panel -----------------------------------------------------------------------
  function issuesPanel(close) {
    const wrap = h('div', { class: 'stack', style: { gap: 0 } });
    let tab = 'spell';
    const draw = () => {
      const d = ed.issues || { spell: [], style: [] };
      const story = allFindings();
      const tabs = seg([['spell', `Spelling ${d.spell.length}`], ['style', `Style ${d.style.length}`], ['story', `Story ${story.length}`]], tab, v => { tab = v; draw(); });
      const list = h('div', { class: 'list' });
      if (tab === 'spell') {
        d.spell.slice(0, 80).forEach(m => list.append(h('div', { class: 'issue' }, h('i', { class: 'dot error' }), h('div', { class: 'grow' }, h('b', {}, m.w), h('div', { class: 'row wrap', style: { marginTop: '6px', gap: '6px' } },
          m.sug.map(sg => h('button', { class: 'chip sl', onClick: () => { applyFix(m, sg); close?.(); } }, sg)),
          h('button', { class: 'chip sl', onClick: () => addWord(m.w) }, 'Add to dictionary'))))));
        if (!d.spell.length) list.append(h('p', { class: 'muted', style: { padding: '16px' } }, 'No spelling problems. Names from your story bible are never flagged.'));
      } else if (tab === 'style') {
        d.style.slice(0, 80).forEach(m => list.append(h('button', { class: 'issue sl', onClick: () => { ed.select(m.s, m.e); close?.(); } }, h('i', { class: `dot ${m.level === 'warn' ? 'warn' : 'info'}` }), h('div', { class: 'grow' }, m.msg, h('div', { class: 't-small muted' }, ed.text().slice(m.s, m.e).slice(0, 60))), m.fix != null && h('span', { class: 'chip', onClick: (e) => { e.stopPropagation(); applyFix(m, m.fix); } }, m.fix === '' ? 'Remove' : 'Fix'))));
        if (!d.style.length) list.append(h('p', { class: 'muted', style: { padding: '16px' } }, 'No style hints right now.'));
      } else {
        story.forEach(f => list.append(h('button', { class: 'issue sl', onClick: () => { const t = ed.text(); const i = f.quote ? t.indexOf(f.quote.trim()) : -1; if (i >= 0 && f.chapter === S.book.chapters.findIndex(c => c.id === S.chapterId)) { ed.select(i, i + f.quote.trim().length); close?.(); } else if (f.chapter != null && S.book.chapters[f.chapter]) { load(S.book.chapters[f.chapter].id); close?.(); } } },
          h('i', { class: `dot ${f.level === 'error' ? 'error' : f.level === 'info' ? 'info' : 'warn'}` }), h('div', { class: 'grow' }, f.msg, f.quote && h('div', { class: 't-small muted', style: { fontFamily: 'var(--serif)' } }, `“${f.quote}”`), f.fix && h('div', { class: 't-small' }, 'Try: ' + f.fix), h('div', { class: 't-label muted' }, `${S.book.chapters[f.chapter]?.title || ''}${f.src === 'ai' ? ' · AI' : ' · story bible'}`)))));
        if (!story.length) list.append(h('p', { class: 'muted', style: { padding: '16px' } }, aiReady() ? 'No story problems found. HyPen rechecks as you write.' : 'Offline checks compare your text with the story bible. Add an AI key to also catch plot holes.'));
        if (aiReady()) list.append(h('div', { style: { padding: '8px 16px' } }, btn('Check story now', () => { close?.(); runCheck(); }, 'tonal', 'ai')));
      }
      wrap.replaceChildren(h('div', { style: { padding: '0 0 12px' } }, tabs), list);
    };
    draw();
    wrap.redraw = draw;
    return wrap;
  }
  function issuesSheet() { const p = issuesPanel(() => s.close()); const s = sheet({ title: 'Checks', body: p }); }
  function renderSide() {
    if (!mq.matches) { leftEl.replaceChildren(); rightEl.replaceChildren(); return; }
    leftEl.replaceChildren(h('div', { class: 'sect' }, 'Chapters'), h('div', { class: 'scroll' }, chapterList()));
    const p = issuesPanel();
    rightEl.replaceChildren(h('div', { class: 'sect' }, 'Checks'), h('div', { class: 'scroll', style: { padding: '0 8px' } }, p));
  }
  onFindings(() => rightEl.querySelector('.stack')?.redraw?.());

  function applyFix(m, text) {
    const t = ed.text().slice(m.s, m.e);
    if (m.w && t !== m.w) return toast('That text has changed. It will recheck in a moment.');
    ed.replace(m.s, m.e, text);
  }
  function addWord(w) {
    const lw = w.toLowerCase();
    if (!S.settings.dict.includes(lw)) S.settings.dict.push(lw);
    saveSettings(); ed.scanNow(); toast(`“${w}” added to your dictionary.`);
  }

  // click a flagged word to fix it in place
  let pop = null;
  const closePop = () => { pop?.remove(); pop = null; };
  ed.body.addEventListener('pointerup', () => setTimeout(() => {
    closePop();
    const sel = getSelection();
    if (!sel.isCollapsed || !ed.issues) return;
    const off = ed.caretOffset();
    if (off == null) return;
    const m = ed.issues.spell.find(i => off >= i.s && off <= i.e) || ed.issues.style.find(i => i.fix != null && off >= i.s && off <= i.e);
    if (!m) return;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const chips = m.sug ? m.sug.map(sg => h('button', { class: 'chip sl', onClick: () => { closePop(); applyFix(m, sg); } }, sg)) : [h('button', { class: 'chip sl', onClick: () => { closePop(); applyFix(m, m.fix); } }, m.fix === '' ? 'Remove duplicate' : 'Fix it')];
    if (m.sug) chips.push(h('button', { class: 'chip sl', onClick: () => { closePop(); addWord(m.w); } }, 'Add to dictionary'));
    pop = h('div', { class: 'pop', style: { pointerEvents: 'auto', left: Math.max(8, Math.min(rect.left, innerWidth - 300)) + 'px', top: Math.min(rect.bottom + 8, innerHeight - 140) + 'px', position: 'fixed' } }, m.sug && !m.sug.length ? h('span', { class: 't-small muted', style: { padding: '6px 10px' } }, 'No suggestions') : null, chips);
    document.getElementById('layer').append(pop);
  }, 0));
  desk.addEventListener('scroll', closePop, { passive: true });
  ed.body.addEventListener('input', closePop);

  // ---- collaboration ---------------------------------------------------------------------------
  function collabSheet() {
    const info = syncInfo();
    if (info) {
      const link = `${info.url}  ·  code ${info.room}`;
      const peers = h('div', { class: 'stack' }, ...(info.peers.length ? info.peers.map(p => h('span', { class: 'peer' }, h('i', { style: { background: p.color } }), p.name)) : [h('span', { class: 'muted t-small' }, 'Nobody else is here yet.')]));
      sheet({ title: 'Collaboration', body: h('div', { class: 'stack' }, h('div', { class: 'card' }, h('div', { class: 't-label muted' }, 'Room code'), h('div', { class: 't-display', style: { fontSize: '30px', letterSpacing: '.08em' } }, info.room), h('div', { class: 't-small muted' }, info.url)), peers, info.error && h('p', { style: { color: 'var(--error)' } }, info.error)),
        actions: (close) => [btn('Copy invite', () => { navigator.clipboard?.writeText(`Join my HyPen chapter. Server: ${info.url} Code: ${info.room}`); toast('Invite copied.'); }, 'tonal', 'copy'), btn('Stop sharing', () => { stopSync(); close(); renderBar(); toast('Stopped sharing.'); }, 'danger')] });
      return;
    }
    const name = input({ value: S.settings.collabName || '', placeholder: 'Your name' });
    const url = input({ value: S.settings.relayUrl || '', placeholder: 'https://your-relay.example.com or http://192.168.1.20:7878', inputmode: 'url', autocapitalize: 'off' });
    const code = input({ placeholder: 'Room code', autocapitalize: 'off' });
    const go2 = async (host) => {
      const n = name.value.trim() || 'Writer';
      S.settings.collabName = n; saveSettings();
      try {
        let u = url.value.trim(); let room = host ? randomRoom() : code.value.trim().toLowerCase();
        if (host && !u) { if (!isNative) throw new Error('Enter the address of a relay server. Desktop builds of HyPen can host one for you.'); u = await startHosting(7878); }
        if (!u) throw new Error('Enter the relay address first.');
        if (!/^https?:\/\//.test(u)) u = 'http://' + u;
        if (!host && room.length < 6) throw new Error('Room codes have at least 6 characters.');
        S.settings.relayUrl = url.value.trim(); saveSettings();
        flush();
        await startSync({ url: u, room, name: n, editor: ed, page, host, title: chapter().title });
        s.close(); renderBar(); collabSheet();
      } catch (e) { toast(e.message); }
    };
    const s = sheet({ title: 'Collaborate on this chapter', body: h('div', {}, h('p', { class: 't-small muted' }, 'Everyone connects to a relay. Start one with “hypen-tools relay”, or let the desktop app host it on your network.'), field('Your name', name), field('Relay address', url), field('Room code (to join)', code)),
      actions: () => [btn('Join', () => go2(false), 'outlined'), btn('Start new room', () => go2(true))] });
  }
  on('sync', renderBar);
  document.addEventListener('hypen-sync', renderBar);
  addEventListener('hypen-sync', renderBar);

  // ---- keyboard & viewport ---------------------------------------------------------------------
  ed.body.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && state.options.length) { e.preventDefault(); acceptOption(state.options[0]); }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'f') { e.preventDefault(); toggleFind(); }
      if (k === 's') { e.preventDefault(); flush(); toast('Saved.'); }
    }
  });
  ed.body.addEventListener('focus', () => document.body.classList.add('typing'));
  ed.body.addEventListener('blur', () => setTimeout(() => !ed.body.matches(':focus') && document.body.classList.remove('typing'), 150));
  ed.addEventListener('change', () => requestAnimationFrame(() => {
    if (!ed.hasSelection()) return;
    const r = getSelection().getRangeAt(0); const rect = r.getClientRects()[0]; if (!rect) return;
    const box = desk.getBoundingClientRect(), pad = 90;
    if (rect.bottom > box.bottom - pad) desk.scrollTop += rect.bottom - box.bottom + pad;
    else if (rect.top < box.top + 20) desk.scrollTop -= box.top - rect.top + 60;
  }));
  ed.body.addEventListener('keydown', e => e.key === 'Escape' && closePop());

  function applySettings() {
    const s = S.settings;
    view.style.setProperty('--fs', s.fontSize + 'px'); view.style.setProperty('--lh', s.lineHeight); view.style.setProperty('--page-w', s.pageWidth + 'px');
    ed.body.classList.toggle('indent', s.indent);
    ed.scanNow();
  }
  on('settings', applySettings);
  applySettings();
  syncMq();
  return { el: view, load, flush, editor: ed, show: () => { renderBar(); renderAssist(); renderSide(); syncMq(); } };
}
