// The writing screen.
import { core } from './bridge.js';
import { Editor, buildMap, offsetOf } from './editor.js';
const buildText = (n) => buildMap(n).text;
import { h, ic, icon, iconBtn, btn, sheet, menu, toast, field, input, textarea, seg, fmt, bars, confirmSheet, debounce } from './lib.js';
import { aiActionsSheet } from './aiactions.js';
import { outlineSheet, insightsSheet, snippetPicker } from './writertools.js';
import { S, countWords, on, emit, touch, chapter, addChapter, moveChapter, deleteChapter, bookWords, logWords, snapshot, knownWords, saveSettings, saveStats, writtenToday } from './state.js';
import { stripMarks, hasMarks, marksToHtml } from './thoughts.js';
import { refreshMemorySoon } from './bookmem.js';
import { turnPage, celebrate } from './motion.js';
import { cleanContinuation } from './aiguard.js';
import { suggestMode, ghostLength, delayFor, firstWord, suggestSheet, QUIET_WORDS } from './suggest.js';
import { aiReady, ask, findings, setFindings, localContinuity, storyCheck, allFindings, onFindings } from './ai.js';
import { createChat } from './chat.js';
import { applyTypography, typographySheet, fontPicker } from './typography.js';
import { ensureFont } from './fonts.js';
import { stopSync, syncInfo } from './collab.js';
import { coWriteSheet } from './cowrite.js';
import { initFocus } from './focus.js';
import { isNative } from './bridge.js';
import { exportSheet } from './exporter.js';
import { wordsSheet, wordsPanel } from './words.js';
import { bookDetailsSheet } from './bookmeta.js';
import { pushBack } from './back.js';
import { sprintSheet, sprintActive } from './sprint.js';

export { countWords };
const SWATCH = ['#000000', '#5b5b5b', '#9e9e9e', '#ffffff', '#c92a2a', '#e8590c', '#f08c00', '#2f9e44', '#1971c2', '#6741d9', '#c2255c', '#0b7285'];

export function createWrite(go) {
  const ed = new Editor();
  const title = h('input', { class: 'chapter-title', placeholder: 'Chapter title', 'aria-label': 'Chapter title', enterkeyhint: 'next', onInput: () => { chapter().title = title.value; touch(); renderBar(); }, onKeydown: e => { if (e.key === 'Enter') { e.preventDefault(); ed.focus(); } } });
  const page = h('div', { class: 'page' }, title, ed.body);
  const desk = h('div', { class: 'desk' }, page);
  initFocus(ed.body, desk);
  const barEl = h('div', { class: 'appbar' });
  const findEl = h('div', { class: 'findbar hide' });
  const assistEl = h('div', { class: 'assist' });
  const toolsEl = h('div', { class: 'tools', role: 'toolbar', 'aria-label': 'Formatting' });
  const leftEl = h('aside', { class: 'side left' });
  const rightEl = h('aside', { class: 'side' });
  const view = h('div', { class: 'shell' }, leftEl, h('div', { class: 'main' }, barEl, findEl, desk, assistEl, toolsEl), rightEl);
  view.classList.add('write-root');

  let state = { options: [], ghost: '', thinking: false, hint: false, spell: 0, style: 0, sel: '', stats: null, fixed: null };
  let fixTimer = 0;
  let sugSeq = 0, lastCheck = 0, checkDirty = false;

  function renderAll() { renderBar(); renderAssist(); renderSide(); }

  // ---- chapter loading & saving --------------------------------------------------
  let loaded = null; // id of the chapter the editor currently holds
  function load(id) {
    refreshMemorySoon(2500);
    const was = loaded; flush();
    stopSync();
    S.chapterId = id;
    loaded = id;
    const c = chapter();
    title.value = c.title;
    ed.setHtml(c.html);
    for (const m of String(c.html).matchAll(/face="([^"]+)"/g)) ensureFont(m[1]);
    desk.scrollTop = 0;
    if (was && was !== id) { const ch = S.book.chapters; turnPage(desk, ch.findIndex(x => x.id === id) > ch.findIndex(x => x.id === was) ? 'next' : 'prev'); }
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
    goalCheck();
    const b = S.book;
    if (!b.versions[0] || Date.now() - b.versions[0].at > 30 * 60e3) snapshot(b, 'Auto save'); else touch();
    renderBar();
  }
  /** Once a day, when today's words reach the daily goal, celebrate. */
  function goalCheck() {
    const goal = S.settings.dailyGoal || 0, day = new Date().toISOString().slice(0, 10);
    if (!goal || S.stats.goalDay === day) return;
    let today = 0; for (const b of S.books) { const e = b.log?.[day]; if (e) today += Math.max(0, e.end - e.start); }
    if (today >= goal) { S.stats.goalDay = day; saveStats(); toast(`Daily goal reached: ${fmt(today)} words`); celebrate(innerWidth / 2, innerHeight * .35); }
  }
  ed.addEventListener('change', (ev) => {
    save(); state.options = []; state.ghost = ''; sugSeq++; checkDirty = true; autoFixSoon(ev.detail);
    // taking a word can trigger a second change (autocorrect), so the rest of the suggestion survives for a moment
    if (sg.keep && (!sg.keepAt || Date.now() - sg.keepAt < 300)) { sg.keepAt ||= Date.now(); if (ed.setGhost(sg.keep)) state.ghost = sg.keep; else liveSoon(); }
    else { sg.keep = ''; sg.keepAt = 0; liveSoon(); }
    renderAssist();
  });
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

  /** Re-read the open chapter after something else (the AI chat) changed it. Never flushes the stale editor over it. */
  function reloadChapter() {
    const c = chapter(); if (!c || loaded !== c.id) return;
    title.value = c.title;
    ed.setHtml(c.html);
    state.options = []; state.ghost = '';
    ed.scanNow(); renderAll();
  }
  /** The word under the caret, or the selected word(s), with its sentence. Selects it so it can be replaced. */
  function wordTarget() {
    let sel = ed.selectionText().trim(), range = null;
    if (!sel) {
      const off = ed.caretOffset(), t = ed.text();
      if (off == null) return null;
      const re = /[\p{L}\p{N}][\p{L}\p{N}'\u2019-]*/gu;
      for (let m; (m = re.exec(t));) if (off >= m.index && off <= m.index + m[0].length) { ed.select(m.index, m.index + m[0].length, false); sel = m[0]; break; }
      if (!sel) return null;
    }
    if (getSelection().rangeCount) range = getSelection().getRangeAt(0).cloneRange();
    const text = ed.text(), at = text.indexOf(sel), around = at < 0 ? sel : text.slice(Math.max(0, at - 160), at + sel.length + 160);
    const sentence = (around.split(/(?<=[.!?])\s+/).find(x => x.includes(sel)) || around).trim();
    return { word: sel.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), sentence, range };
  }
  function wordsHere() {
    const t = wordTarget() || { word: '', sentence: '', range: null };
    const sh = wordsSheet({ word: t.word, sentence: t.sentence, onUse: (w) => {
      sh.close(); ed.focus();
      if (t.range) { const g = getSelection(); g.removeAllRanges(); g.addRange(t.range); document.execCommand('insertText', false, w); }
      else ed.insertAtCaret(w);
    } });
  }
  let focusOff = null;
  function focusMode() {
    view.classList.add('focus');
    const exit = h('button', { class: 'focus-exit sl', onClick: () => off() }, ic('close'), 'Exit focus');
    document.body.append(exit);
    const unback = pushBack(() => off());
    const off = () => { unback(); view.classList.remove('focus'); exit.remove(); focusOff = null; ed.focus(); };
    focusOff = off;
  }

  function openOutline() {
    outlineSheet({
      html: () => ed.getHtml(),
      setHtml: (html) => { ed.setHtml(html); save(); },
      jump: (block) => ed.jumpToBlock(block),
      breakHere: () => ed.insertHtml('<hr class="scene-break"><p><br></p>'),
    });
  }
  function moreMenu() {
    menu([
      { icon: 'download', label: 'Export', sub: 'Word, PDF, EPUB and more', onSelect: () => exportSheet(S.book, { chapterId: loaded, flush }) },
      { icon: 'users', label: 'Characters', sub: 'Cast, lookalikes and character sheets', onSelect: () => go('cast') },
      { icon: 'dict', label: 'Words', sub: 'Dictionary, thesaurus, wiki and better words', onSelect: wordsHere },
      { icon: 'brain', label: 'Brainstormer', sub: 'Ask about all your books', onSelect: () => { flush(); go('brainstorm'); } },
      { icon: 'eye', label: 'Focus mode', sub: 'Hide everything but the page', onSelect: focusMode },
      { icon: 'clock', label: 'Writing sprint', sub: sprintActive() ? 'One is already running' : 'Race a timer and count your words', onSelect: () => !sprintActive() && sprintSheet({ count: () => bookWords(S.book), host: desk.parentNode }) },
      { icon: 'write', label: S.settings.typewriter ? 'Typewriter scrolling: on' : 'Typewriter scrolling', sub: 'Keep the line you are writing in the middle', onSelect: () => { S.settings.typewriter = !S.settings.typewriter; saveSettings(); toast(S.settings.typewriter ? 'Typewriter scrolling on.' : 'Typewriter scrolling off.'); } },
      { icon: 'outline', label: 'Scenes', sub: 'See and reorder this chapter’s scenes', onSelect: openOutline },
      { icon: 'stats', label: 'Writing insights', sub: 'Readability, rhythm, repeated words', onSelect: () => insightsSheet(() => ed.text(), (w) => toggleFind(w)) },
      { icon: 'bolt', label: 'Snippets', sub: 'Type ;sb and more to expand text', onSelect: () => snippetPicker(x => ed.insertAtCaret(x)) },
      { icon: 'image', label: 'Book details and style', sub: 'Cover, genres, tense and point of view', onSelect: () => bookDetailsSheet(S.book, renderBar) },
      { divider: true },
      { icon: 'wand', label: 'Auto format chapter', sub: 'Quotes, dashes, spacing, capitals', onSelect: async () => { const n = await ed.autoFormat(); toast(n ? 'Chapter formatted.' : 'Nothing to fix.'); } },
      { icon: 'ai', label: 'Check story now', sub: aiReady() ? 'Look for plot holes and contradictions' : 'Needs an AI key in Settings', onSelect: runCheck },
      { icon: 'people', label: 'Co-write', sub: 'Write with friends live, no server needed', onSelect: collabSheet },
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
  Object.assign(T, {
    snip: tb('Snippets', 'bolt', () => snippetPicker(x => ed.insertAtCaret(x))),
    ai: tb('AI actions', 'ai', openAiActions),
    scenebrk: tb('Scene break', 'outline', () => ed.insertHtml('<hr class="scene-break"><p><br></p>')),
    find: tb('Find and replace', 'search', () => toggleFind()),
  });
  // The everyday tools stay in one short row; the rest slide out from the last button.
  const moreRow = h('div', { class: 'tools-row tools-more', 'aria-hidden': 'true' }, T.strike, T.color, T.mark, T.ol, T.quote, T.link, T.image, T.table, T.scenebrk, T.brk, T.find, T.clear);
  const moreBtn = tb('More tools', 'chev', () => setMore(!toolsEl.classList.contains('open')));
  moreBtn.classList.add('tools-toggle');
  function setMore(on) {
    toolsEl.classList.toggle('open', on);
    moreBtn.setAttribute('aria-expanded', String(on));
    moreRow.setAttribute('aria-hidden', String(!on));
    moreRow.toggleAttribute('inert', !on);
    S.settings.toolsOpen = on; saveSettings();
  }
  toolsEl.append(h('div', { class: 'tools-row tools-main' }, T.undo, T.redo, sep(), T.bold, T.italic, T.underline, sep(), T.style, T.ul, sep(), T.snip, T.ai, moreBtn), moreRow);
  moreRow.toggleAttribute('inert', true);
  if (S.settings.toolsOpen) setMore(true);
  function openAiActions() {
    aiActionsSheet({
      rewrite, continueNow: () => continueNow(), ideasNow,
      askAbout: () => { const q = ed.selectionText().trim().slice(0, 600); const c = createChat({ go, onInsert, compact: true, flush, refresh: reloadChapter }); chatSheet(c); c.prefill(`About this passage:\n“${q}”\n\n`); },
      hasSelection: () => !!(ed.selectionText() || '').trim(),
      selectBlock: () => { if (ed.selectBlock()) return true; toast('Click in a paragraph first.'); return false; },
    });
  }
  ed.addEventListener('caret', debounce(() => {
    const f = ed.formatState();
    for (const [k, v] of Object.entries({ bold: f.bold, italic: f.italic, underline: f.underline, strike: f.strike, ul: f.ul, ol: f.ol, quote: f.block === 'blockquote' })) T[k].setAttribute('aria-pressed', String(!!v));
    const sel = ed.selectionText();
    if (sel !== state.sel) { state.sel = sel; renderAssist(); }
  }, 120));

  function formatSheet() {
    const f = ed.formatState();
    const blocks = [['p', 'Body', 'Normal text'], ['h1', 'Heading', 'Part title'], ['h2', 'Heading 2', 'Scene title'], ['h3', 'Heading 3', 'Small heading'], ['blockquote', 'Quote', 'Set apart']];
    const sizes = [10, 11, 12, 14, 16, 18, 24, 32];
    const s = sheet({ title: 'Text style', body: h('div', { class: 'stack' },
      h('div', { class: 'fmt-grid' }, blocks.map(([t, l, d]) => h('button', { class: `fmt sl`, 'aria-pressed': String(f.block === t), style: f.block === t ? { background: 'var(--primary-c)' } : null, onClick: () => { s.close(); ed.block(t); } }, h('b', {}, l), h('span', {}, d)))),
      h('div', { class: 't-label muted' }, 'Alignment'),
      h('div', { class: 'row wrap' }, [['left', 'justifyLeft'], ['center', 'justifyCenter'], ['right', 'justifyRight'], ['justify', 'justifyFull']].map(([i, c]) => iconBtn(i, 'Align ' + i, () => { ed.exec(c); s.close(); }, { 'aria-pressed': String(f[i]) })),
        iconBtn('sup', 'Superscript', () => { ed.exec('superscript'); s.close(); }, { 'aria-pressed': String(f.sup) }), iconBtn('sub', 'Subscript', () => { ed.exec('subscript'); s.close(); }, { 'aria-pressed': String(f.sub) })),
      h('div', { class: 't-label muted' }, 'Font'),
      fontPicker({ value: '', search: false, onPick: (n) => { ed.exec('fontName', n === 'Book serif' ? 'serif' : n); } }),
      btn('Page and text settings', () => { s.close(); typographySheet(); }, 'text'),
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
  function toggleFind(prefill) {
    if (!findEl.classList.contains('hide')) { findEl.classList.add('hide'); ed.clearFind(); if (typeof prefill !== 'string') return; }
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
    if (typeof prefill === 'string' && prefill) { q.value = prefill; run(); } else q.focus();
  }

  // ---- chapters -----------------------------------------------------------------------
  const snippetOf = (c) => { const t = String(c.text || '').replace(/\s+/g, ' ').trim(); return t ? t.slice(0, 80) + (t.length > 80 ? '…' : '') : 'Empty so far'; };
  function chapterList(afterPick) {
    const wrap = h('div', { class: 'toc' });
    const draw = () => {
      wrap.replaceChildren(...S.book.chapters.map((c, i) => h('div', { class: `toc-row ${c.id === S.chapterId ? 'sel' : ''}`, style: { '--n': i } },
        h('button', { class: 'toc-main sl', 'aria-current': c.id === S.chapterId ? 'true' : null, onClick: () => { load(c.id); afterPick?.(); } },
          h('span', { class: 'toc-num' }, String(i + 1).padStart(2, '0')),
          h('span', { class: 'toc-body' }, h('b', {}, c.title || 'Untitled chapter'), h('span', { class: 'toc-snip' }, snippetOf(c))),
          h('span', { class: 'toc-words' }, fmt(c.words), h('small', {}, c.words === 1 ? 'word' : 'words'))),
        iconBtn('more', 'Chapter options', () => menu([
          { icon: 'edit', label: 'Rename', onSelect: () => renameSheet(c, draw) },
          { icon: 'up2', label: 'Move up', onSelect: () => { moveChapter(S.book, c.id, -1); draw(); } },
          { icon: 'down2', label: 'Move down', onSelect: () => { moveChapter(S.book, c.id, 1); draw(); } },
          S.book.chapters.length > 1 && { icon: 'trash', label: 'Delete chapter', danger: true, onSelect: async () => { if (await confirmSheet('Delete this chapter?', `“${c.title}” and its ${fmt(c.words)} words will be removed.`)) { const was = S.chapterId === c.id; deleteChapter(S.book, c.id); if (was) load(S.chapterId); draw(); renderSide(); } } },
        ], c.title)))));
      wrap.append(h('div', { class: 'toc-new' }, btn('New chapter', () => { flush(); const c = addChapter(S.book, '', S.chapterId); load(c.id); afterPick?.(); }, 'tonal', 'add')));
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
      if (sel.trim().split(/\s+/).length <= 3) left.append(h('button', { class: 'chip sl primary', onClick: wordsHere }, ic('dict'), 'Words'));
    } else if (state.ghost || state.options.length) {
      if (state.ghost) left.append(h('button', { class: 'chip sl primary chip-in', onClick: acceptGhost }, ic('check'), 'Accept'),
        h('button', { class: 'chip sl', 'aria-label': 'Take the next word', onClick: acceptWord }, '+ Word'),
        h('button', { class: 'chip sl', 'aria-label': 'Suggest something different', onClick: () => continueNow(state.ghost) }, ic('refresh'), 'Another'),
        h('button', { class: 'chip sl', 'aria-label': 'Dismiss suggestion', onClick: dismissGhost }, ic('close')));
      if (state.options.length) left.append(h('button', { class: 'chip sl', 'aria-label': 'Dismiss ideas', onClick: () => { state.options = []; renderAssist(); } }, ic('close')));
      left.append(...state.options.map(o => h('button', { class: 'chip suggest sl', onClick: () => acceptOption(o) }, o)));
    } else if (state.fixed) {
      left.append(h('span', { class: 't-small muted', style: { flex: 'none' } }, 'Fixed a sentence'), h('button', { class: 'chip sl', onClick: undoFix }, ic('undo'), 'Undo'));
    } else if (state.thinking) {
      left.append(h('span', { class: 'state' }, bars(), 'Thinking of what comes next…'));
    } else if (!aiReady()) {
      left.append(h('button', { class: 'state sl', style: { borderRadius: '8px', padding: '6px 8px' }, onClick: () => go('settings') }, ic('ai'), 'Add an AI key for live suggestions'));
    } else {
      const c = chapter(), mode = suggestMode();
      left.append(h('span', { class: 'state' }, ic('ai'), mode === 'auto' ? `Watching · ${fmt(c.words)} words` : `${fmt(c.words)} words`),
        mode !== 'off' ? h('button', { class: 'chip sl', onClick: () => continueNow() }, ic('write'), 'Continue') : null,
        h('button', { class: 'chip sl', onClick: ideasNow }, ic('bulb'), 'Ideas'));
    }
    const worries = findings.ai.filter(f => f.level !== 'info').length + findings.local.length;
    assistEl.classList.toggle('suggesting', !!state.ghost && !(sel && sel.trim().length > 1));
    assistEl.replaceChildren(left,
      aiReady() ? h('button', { class: 'chip sl', 'aria-label': 'Suggestion settings', onClick: () => suggestSheet(renderAssist), style: { flex: 'none' } }, ic('tune')) : null,
      aiReady() && !mq.matches ? h('button', { class: 'chip sl', 'aria-label': 'Chat with the assistant', onClick: () => chatSheet(), style: { flex: 'none' } }, ic('chat')) : null,
      h('button', { class: 'chip sl', 'aria-label': 'Open checks', onClick: issuesSheet, style: { flex: 'none' } }, ic('warn'),
        state.spell ? h('span', { class: 'badge err' }, String(state.spell)) : null, worries ? h('span', { class: 'badge warn' }, String(worries)) : null, !state.spell && !worries ? 'Clear' : null));
  }
  function acceptOption(o) {
    const before = ed.textBeforeCaret(2);
    ed.insertMarked((before && !/\s$/.test(before) ? ' ' : '') + o);
    state.options = []; renderAssist();
  }
  async function rewrite(instruction) {
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    const selection = ed.selectionText();
    const range = getSelection().getRangeAt(0).cloneRange();
    state.thinking = true; state.sel = ''; renderAssist();
    try {
      const full = ed.text(), at = full.indexOf(selection), thought = at >= 0 && ed.isThought(at, at + selection.length);
      const r = await ask('rewrite', { instruction, selection: at >= 0 ? ed.marked(at, at + selection.length) : selection, thought, before: ed.markedBeforeCaret(900) });
      state.thinking = false; renderAssist();
      const out = r.text.trim();
      sheet({ title: 'Suggested rewrite', body: h('div', { class: 'stack' }, h('div', { class: 'card outlined t-small muted' }, selection), h('div', { class: 'card', style: { fontFamily: 'var(--serif)', fontSize: '17px', lineHeight: 1.6 } }, stripMarks(out))),
        actions: (close) => [btn('Keep mine', close, 'text'), btn('Replace', () => { close(); ed.focus(); const g = getSelection(); g.removeAllRanges(); g.addRange(range); (hasMarks(out) ? document.execCommand('insertHTML', false, marksToHtml(out)) : document.execCommand('insertText', false, out)); })] });
    } catch (e) { state.thinking = false; renderAssist(); toast(e.message); }
  }
  function customRewrite() {
    const t = input({ placeholder: 'e.g. make it sound more tense' });
    const s = sheet({ title: 'Rewrite selection', body: field('Instruction', t), actions: (close) => [btn('Cancel', close, 'text'), btn('Rewrite', () => { close(); rewrite(t.value || 'Improve it'); })] });
    setTimeout(() => t.focus(), 50);
  }

  // live suggestions + story checks (only when an AI is configured)
  let liveT = 0;
  const sg = { dismiss: 0, quiet: -1, keep: '' };       // back-off state: dismissals in a row, text length to stay quiet until
  const liveSoon = () => { clearTimeout(liveT); if (suggestMode() === 'auto') liveT = setTimeout(() => liveRun(), delayFor(S.settings.ai, sg.dismiss)); };
  /** Ask for a continuation. `avoid` is a rejected one, so the next goes a different way. */
  async function liveRun({ force = false, avoid = '' } = {}) {
    const a = S.settings.ai;
    if (!aiReady() || (!force && suggestMode() !== 'auto') || !ed.hasSelection() || !ed.atParagraphEnd() || document.hidden) { if (force) toast('Click at the end of a paragraph first.'); return; }
    const ctxText = ed.textBeforeCaret(3000);
    if (!force) {
      // Only suggest at a clean boundary, never mid-word, and stay quiet for a while after a dismissal.
      if (ctxText.trim().length < 60 || !/[\s.,;:!?…"”’)—-]$/.test(ctxText)) return;
      if (a.backoff !== false && sg.quiet >= 0 && (chapter().words || 0) - sg.quiet < QUIET_WORDS) return;
    } else if (ctxText.trim().length < 12) { toast('Write a little more first.'); return; }
    const seq = ++sugSeq; state.thinking = true; renderAssist();
    const stale = () => seq !== sugSeq || ed.textBeforeCaret(3000) !== ctxText;
    try {
      const r = await ask('ghost', { before: ed.markedBeforeCaret(3000), length: ghostLength(), avoid });
      if (stale()) return;
      let t = cleanContinuation(r.text, ctxText).slice(0, 420);
      if (!t) { if (force) toast('Nothing came back. Try again.'); return; }
      if (/\s$/.test(ctxText)) t = t.replace(/^\s+/, ''); else if (!/^[.,;:!?…)”’—-]/.test(t)) t = ' ' + t;
      if (ed.setGhost(t)) state.ghost = t;
    } catch (e) {
      if (seq === sugSeq && (force || !state.hint)) { state.hint = true; toast(e.message); }
    } finally { if (seq === sugSeq) { state.thinking = false; renderAssist(); } }
  }
  const continueNow = (avoid = '') => { clearTimeout(liveT); if (avoid) { ed.clearGhost(); state.ghost = ''; } return liveRun({ force: true, avoid }); };
  /** Three alternative directions, only when asked for. */
  async function ideasNow() {
    if (!aiReady()) return go('settings');
    if (!ed.hasSelection() || !ed.atParagraphEnd()) return toast('Click at the end of a paragraph first.');
    const ctxText = ed.textBeforeCaret(3000);
    if (ctxText.trim().length < 12) return toast('Write a little more first.');
    const seq = ++sugSeq; state.thinking = true; renderAssist();
    try { const r = await ask('suggest', { before: ed.markedBeforeCaret(3000) }); if (seq === sugSeq) state.options = r.options; }
    catch (e) { toast(e.message); }
    finally { if (seq === sugSeq) state.thinking = false; renderAssist(); }
  }
  function dismissGhost() {
    if (!state.ghost) return;
    sg.dismiss++; sg.quiet = chapter().words || 0; sg.keep = '';
    ed.clearGhost(); state.ghost = ''; renderAssist();
  }
  /** Take just the next word and keep the rest of the suggestion showing. */
  function acceptWord() {
    if (!state.ghost) return;
    const { word, rest } = firstWord(stripMarks(state.ghost));
    if (!word) return;
    sg.dismiss = 0; sg.keepAt = 0; sg.keep = rest.trim() ? rest : '';
    ed.clearGhost(); state.ghost = '';
    ed.insertAtCaret(word);
  }
  function acceptGhost() {
    if (!state.ghost) return;
    const t = state.ghost;
    sg.dismiss = 0; sg.quiet = -1; sg.keep = '';
    ed.clearGhost(); state.ghost = '';
    ed.insertMarked(t);
    renderAssist();
  }

  // Auto-fix with undo: when a sentence is finished (a space typed after . ! ?), the AI proofreads just that sentence.
  const autoFixSoon = (detail) => {
    clearTimeout(fixTimer);
    const a = S.settings.ai;
    if (!aiReady() || !a.autofix || detail?.data !== ' ') return;
    fixTimer = setTimeout(autoFix, 700);
  };
  async function autoFix() {
    const sen = ed.lastSentence();
    if (!sen || ed.hasInlineFormat(sen.blk, sen.s, sen.e)) return;
    const { blk, s, e, text } = sen;
    let out;
    try { out = String((await ask('fix', { text, before: ed.markedBeforeCaret(600) })).text || '').trim().replace(/^["“](.*)["”]$/s, (m, g) => (/^["“]/.test(text) ? m : g)); } catch { return; }
    // Accept only a light edit that is still safe to apply where the sentence now sits.
    if (!out || out === text || out.length < text.length * 0.7 || out.length > text.length * 1.35 || /\n/.test(out)) return;
    if (!blk.isConnected || ed.hasInlineFormat(blk, s, e)) return;
    const now = buildText(blk).slice(s, e);
    if (now !== text) return;
    const sel = getSelection();
    if (sel.rangeCount && blk.contains(sel.anchorNode) && !ed.caretAtOrAfter(blk, e)) return;
    if (!ed.replaceIn(blk, s, e, out)) return;
    state.fixed = { blk, s, e: s + out.length, orig: text, fixed: out };
    clearTimeout(state.fixedTimer);
    state.fixedTimer = setTimeout(() => { state.fixed = null; renderAssist(); }, 7000);
    renderAssist();
  }
  function undoFix() {
    const f = state.fixed;
    state.fixed = null;
    if (f && f.blk.isConnected && buildText(f.blk).slice(f.s, f.e) === f.fixed) ed.replaceIn(f.blk, f.s, f.e, f.orig);
    else toast('That sentence has changed since, so it cannot be undone from here.');
    renderAssist();
  }
  const paintStory = () => { const i = S.book.chapters.findIndex(c => c.id === S.chapterId); ed.paintFindings(allFindings().filter(f => f.chapter === i)); };
  onFindings(() => { if (view.isConnected) paintStory(); });
  const checkSoon = debounce(async () => {
    if (!aiReady() || !S.settings.ai.check || !checkDirty || Date.now() - lastCheck < 30000) return;
    checkDirty = false; lastCheck = Date.now();
    try {
      const list = await storyCheck({ live: true });
      paintStory();
      const worst = list.find(f => f.level === 'error');
      if (worst) toast(worst.msg, { label: 'Review', onClick: issuesSheet });
    } catch { /* silent while writing */ }
    renderAssist();
  }, 12000);
  ed.addEventListener('change', checkSoon);
  async function runCheck() {
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    toast('Checking your story…');
    try { const list = await storyCheck({}); paintStory(); toast(list.length ? `${list.length} thing${list.length > 1 ? 's' : ''} to look at.` : 'No problems found.', list.length ? { label: 'Review', onClick: issuesSheet } : null); } catch (e) { toast(e.message); }
    renderAssist();
  }
  const contSoon = debounce(async () => { await localContinuity(); paintStory(); renderAssist(); }, 3000);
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
  function onInsert(text) { ed.focus(); ed.insertAtCaret(text.trim()); toast('Inserted at your cursor.'); }
  function chatSheet(existing) {
    const c = existing || createChat({ go, onInsert, compact: true, flush, refresh: reloadChapter });
    const sh = sheet({ title: 'Chat with your co-writer', cls: 'tall chat-sheet', body: c.el, actions: (close) => [btn('Clear', () => c.clear(), 'text'), btn('Done', close)] });
    c.draw();
    return sh;
  }
  function issuesSheet() { const p = issuesPanel(() => s.close()); const s = sheet({ title: 'Checks', body: p }); }
  let sideTab = 'checks', sideChat = null, sideWords = null;
  function renderSide() {
    if (!mq.matches) { leftEl.replaceChildren(); rightEl.replaceChildren(); return; }
    leftEl.replaceChildren(h('div', { class: 'sect' }, 'Chapters'), h('div', { class: 'scroll' }, chapterList()));
    const tabs = seg([['checks', 'Checks'], ['chat', 'Chat'], ['words', 'Words']], sideTab, v => { sideTab = v; renderSide(); });
    if (sideTab === 'words') {
      sideWords ||= wordsPanel({ compact: true, onUse: (w) => { ed.focus(); ed.insertAtCaret(w); } });
      rightEl.replaceChildren(h('div', { style: { padding: '12px 12px 4px' } }, tabs), h('div', { class: 'scroll', style: { padding: '0 12px 12px' } }, sideWords.el));
      return;
    }
    if (sideTab === 'chat') {
      sideChat ||= createChat({ go, onInsert, compact: true, flush, refresh: reloadChapter });
      rightEl.replaceChildren(h('div', { style: { padding: '12px 12px 4px' } }, tabs), sideChat.el);
      sideChat.draw();
      return;
    }
    const p = issuesPanel();
    rightEl.replaceChildren(h('div', { style: { padding: '12px 12px 4px' } }, tabs), h('div', { class: 'scroll', style: { padding: '0 8px' } }, p));
  }
  onFindings(() => rightEl.querySelector('.stack')?.redraw?.());

  function applyFix(m, text) {
    const t = ed.text().slice(m.s, m.e);
    if (m.w && t !== m.w) return toast('That text has changed. It will recheck in a moment.');
    ed.replace(m.s, m.e, text);
    learnFix(m.w, text);
  }
  /** The second time you pick the same fix for the same word, autocorrect starts doing it for you. */
  function learnFix(from, to) {
    if (!S.settings.tapFix || !from || !/^[\p{L}'’]+$/u.test(from) || !/^[\p{L}'’]+$/u.test(to)) return;
    const L = S.settings.learn, key = from.toLowerCase() + '>' + to;
    L.hits[key] = (L.hits[key] || 0) + 1;
    if (L.hits[key] >= 2 && !L.fixes[from.toLowerCase()]) {
      L.fixes[from.toLowerCase()] = to;
      toast(`Learned: ${from} → ${to}.`, { label: 'Undo', onClick: () => { delete L.fixes[from.toLowerCase()]; L.hits[key] = 0; saveSettings(); } });
    }
    saveSettings();
  }
  ed.addEventListener('undofix', (e) => {
    const { from } = e.detail;
    if (!/^[\p{L}'’]+$/u.test(from)) return;
    const lw = from.toLowerCase(), L = S.settings.learn;
    if (!L.never.includes(lw)) L.never.push(lw);
    saveSettings(); ed.scanNow();
    toast(`Got it. “${from}” will be left alone.`);
  });
  function addWord(w) {
    const lw = w.toLowerCase();
    if (!S.settings.dict.includes(lw)) S.settings.dict.push(lw);
    saveSettings(); ed.scanNow(); toast(`“${w}” added to your dictionary.`);
  }

  // click a flagged word to fix it in place
  let pop = null;
  const closePop = () => { pop?.remove(); pop = null; };
  ed.body.addEventListener('click', () => setTimeout(() => {
    closePop();
    const sel = getSelection();
    if (!sel.isCollapsed || !ed.issues) return;
    const off = ed.caretOffset();
    if (off == null) return;
    const m = ed.issues.spell.find(i => off >= i.s && off <= i.e) || ed.issues.style.find(i => i.fix != null && off >= i.s && off <= i.e);
    if (!m) { const f = ed.findingAt(off); if (f) storyPop(f, sel.getRangeAt(0).getBoundingClientRect()); return; }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const chips = m.sug ? m.sug.map(sg => h('button', { class: 'chip sl', onClick: () => { closePop(); applyFix(m, sg); } }, sg)) : [h('button', { class: 'chip sl', onClick: () => { closePop(); applyFix(m, m.fix); } }, m.fix === '' ? 'Remove duplicate' : 'Fix it')];
    if (m.sug) chips.push(h('button', { class: 'chip sl', onClick: () => { closePop(); addWord(m.w); } }, 'Add to dictionary'));
    pop = h('div', { class: 'pop', style: { pointerEvents: 'auto', left: Math.max(8, Math.min(rect.left, innerWidth - 300)) + 'px', top: Math.min(rect.bottom + 8, innerHeight - 140) + 'px', position: 'fixed' } }, m.sug && !m.sug.length ? h('span', { class: 't-small muted', style: { padding: '6px 10px' } }, 'No suggestions') : null, chips);
    document.getElementById('layer').append(pop);
  }, 30));
  /** A tapped plot-hole or continuity warning: what is wrong, what to try, and a way to dismiss it. */
  function storyPop(f, rect) {
    const kind = f.src === 'ai' ? 'Story check' : 'Story bible';
    pop = h('div', { class: 'pop story', style: { pointerEvents: 'auto', position: 'fixed', left: Math.max(8, Math.min(rect.left, innerWidth - 316)) + 'px', top: Math.min(rect.bottom + 8, innerHeight - 220) + 'px', width: 'min(308px, calc(100vw - 16px))' } },
      h('div', { class: 't-label muted' }, `${kind} · ${f.level === 'error' ? 'likely mistake' : f.level === 'info' ? 'note' : 'worth a look'}`),
      h('div', { class: 't-body' }, f.msg), f.fix ? h('div', { class: 't-small' }, 'Try: ' + f.fix) : null,
      h('div', { class: 'row wrap', style: { marginTop: '8px', gap: '6px' } },
        h('button', { class: 'chip sl', onClick: () => { closePop(); dismissFinding(f); } }, 'Dismiss'),
        h('button', { class: 'chip sl', onClick: () => { closePop(); issuesSheet(); } }, 'All checks'),
        aiReady() ? h('button', { class: 'chip sl', onClick: () => { closePop(); askAbout(f); } }, 'Ask the assistant') : null));
    document.getElementById('layer').append(pop);
  }
  function dismissFinding(f) {
    findings.ai = findings.ai.filter(x => x !== f); findings.local = findings.local.filter(x => x !== f);
    setFindings('ai', findings.ai); paintStory();
  }
  function askAbout(f) {
    const c = createChat({ go, onInsert, compact: true, flush, refresh: reloadChapter });
    chatSheet(c);
    c.send(`About this warning in my chapter: "${f.msg}"${f.quote ? ` (the passage: “${f.quote}”)` : ''}. Is it a real problem, and how could I fix it?`);
  }
  desk.addEventListener('scroll', closePop, { passive: true });
  ed.body.addEventListener('input', closePop);
  ed.body.addEventListener('input', () => { S.lastTyped = Date.now(); refreshMemorySoon(30000); });

  // ---- collaboration ---------------------------------------------------------------------------
  function collabSheet() { coWriteSheet({ ed, page, chapterTitle: () => chapter().title, flush, renderBar }); }
  on('sync', renderBar);
  document.addEventListener('hypen-sync', renderBar);
  addEventListener('hypen-sync', renderBar);

  // ---- keyboard & viewport ---------------------------------------------------------------------
  ed.body.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && state.ghost) { e.preventDefault(); acceptGhost(); }
    else if (e.key === 'ArrowRight' && (e.ctrlKey || e.metaKey) && state.ghost) { e.preventDefault(); acceptWord(); }
    else if (e.key === 'Tab' && state.options.length) { e.preventDefault(); acceptOption(state.options[0]); }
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
    if (S.settings.typewriter) { const d = rect.top - (box.top + box.height * 0.42); if (Math.abs(d) > 2) desk.scrollTo({ top: desk.scrollTop + d, behavior: Math.abs(d) > 120 ? 'auto' : 'smooth' }); return; }
    if (rect.bottom > box.bottom - pad) desk.scrollTop += rect.bottom - box.bottom + pad;
    else if (rect.top < box.top + 20) desk.scrollTop -= box.top - rect.top + 60;
  }));
  ed.body.addEventListener('keydown', e => { if (e.key === 'Escape') { closePop(); dismissGhost(); } });
  // moving the caret away from the end of the paragraph drops the ghost
  ed.addEventListener('caret', () => { if (ed.ghost && !(ed.hasSelection() && ed.blockAtCaret() === ed.ghost.blk && ed.atParagraphEnd())) { ed.clearGhost(); state.ghost = ''; renderAssist(); } });
  // tapping just after the end of the text takes the ghost suggestion
  ed.body.addEventListener('click', (e) => {
    const g = ed.ghost; if (!g || !g.blk.isConnected) return;
    const r = new Range(); r.selectNodeContents(g.blk); r.collapse(false);
    const rc = r.getBoundingClientRect(), box = g.blk.getBoundingClientRect();
    if (e.clientY >= box.bottom - rc.height * 1.4 && e.clientX > rc.right - 2 && g.blk.contains(e.target) || e.target === g.blk && e.clientX > rc.right) setTimeout(() => state.ghost && acceptGhost(), 0);
  });

  function applySettings() {
    applyTypography(view);
    ed.body.classList.toggle('indent', !!S.settings.indent);
    ed.scanNow();
  }
  on('settings', applySettings);
  applySettings();
  syncMq();
  return { el: view, load, flush, editor: ed, reload: reloadChapter, back: () => { if (!findEl.classList.contains('hide')) { toggleFind(); return true; } return false; }, show: () => { renderBar(); renderAssist(); renderSide(); syncMq(); } };
}
