// The chat component. One implementation for every place the AI talks to the writer:
// the Assistant tab, the side panel, the phone chat sheet (scope "book"), and the main-menu Brainstormer (scope "library").
import { h, ic, icon, iconBtn, btn, menu, toast, bars } from './lib.js';
import { S, touch, saveSettings } from './state.js';
import { kvSet } from './store.js';
import { aiReady, ask } from './ai.js';
import { renderMd, extractBlocks, mdToPlain, insertable } from './md.js';
import { applyAction, describe, findBook } from './actions.js';
import { libraryContext, EDIT_MODES, chapterMarked } from './aictx.js';

const QUICK = {
  book: ['Continue this scene', 'Give me three ways this chapter could end', 'What is my protagonist missing emotionally?', 'Brainstorm a twist I haven’t seen coming'],
  library: ['Help me start a new book', 'What should I write next?', 'Look for problems across my books', 'Compare my projects'],
};

/** Short excerpts of every earlier chapter so the model sees the whole story, not just this page. */
function storyExcerpts() {
  const b = S.book, i = b.chapters.findIndex(c => c.id === S.chapterId);
  return b.chapters.slice(0, Math.max(0, i)).map(c => {
    const t = chapterMarked(c).replace(/\s+/g, ' ').trim();
    return `[${c.title}] ${t.length > 700 ? t.slice(0, 300) + ' … ' + t.slice(-350) : t}`;
  }).join('\n').slice(-6000);
}

const savedBrainstorm = () => kvSet('brainstorm', S.brainstorm);

/**
 * scope: 'book' | 'library'.  onInsert(text) adds an "Insert at cursor" button (book scope).
 * flush()/refresh() let applied edits sync with an open editor.
 */
export function createChat({ go, onInsert, compact = false, scope = 'book', flush, refresh }) {
  const lib = scope === 'library';
  const root = h('div', { class: `chat ${compact ? 'compact' : ''} ${lib ? 'brain' : ''}` });
  const msgs = () => lib ? (S.brainstorm.messages ||= []) : (S.book.chat ||= []);
  const save = () => lib ? savedBrainstorm() : touch();
  const undos = new Map(); // `${msgIndex}:${actionIndex}` -> undo fn, lives only this session
  let busy = false;
  const log = h('div', { class: 'chat-log stack' });
  const box = h('textarea', { rows: 1, placeholder: lib ? 'Ask about any of your books' : 'Ask about your story', 'aria-label': 'Message', enterkeyhint: 'send',
    onInput: () => { box.style.height = 'auto'; box.style.height = Math.min(140, box.scrollHeight) + 'px'; },
    onKeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); } } });
  const bar = h('div', { class: 'chat-bar' });
  const composer = h('div', { class: 'composer' }, box, iconBtn('send', 'Send', () => send(), { class: 'icon-btn sl send-btn' }));
  root.append(log, bar, composer);

  const modeLabel = () => (EDIT_MODES.find(m => m[0] === (S.settings.ai.edit || 'off')) || EDIT_MODES[0])[1];
  function drawBar() {
    const focused = lib && S.brainstorm.focus && S.books.find(b => b.id === S.brainstorm.focus);
    bar.replaceChildren(
      h('button', { class: `chip sl ${S.settings.ai.edit === 'auto' ? 'on' : ''}`, 'aria-label': 'Whether the AI may edit your books', onClick: () => menu(EDIT_MODES.map(([k, l]) => ({
        label: l, selected: (S.settings.ai.edit || 'off') === k, icon: k === 'off' ? 'eye' : k === 'ask' ? 'check' : 'wand',
        sub: k === 'off' ? 'The AI only talks; you make the changes' : k === 'ask' ? 'It proposes edits, you tap Apply' : 'It edits right away; you can undo each change',
        onSelect: () => { S.settings.ai.edit = k; saveSettings(); drawBar(); } })), 'Let the AI edit your books?') }, ic('edit'), `Edits: ${modeLabel()}`),
      lib && h('button', { class: `chip sl ${focused ? 'on' : ''}`, onClick: () => menu([{ label: 'Whole library', selected: !focused, icon: 'library', onSelect: () => { S.brainstorm.focus = null; savedBrainstorm(); drawBar(); } },
        ...S.books.map(b => ({ label: b.title, selected: b.id === S.brainstorm.focus, icon: 'book', onSelect: () => { S.brainstorm.focus = b.id; savedBrainstorm(); drawBar(); } }))], 'Look closely at…') }, ic('book'), focused ? focused.title.slice(0, 22) : 'Whole library'));
  }

  async function send(text = box.value) {
    text = text.trim();
    if (!text || busy) return;
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    box.value = ''; box.style.height = 'auto';
    msgs().push({ role: 'user', content: text });
    busy = true; draw();
    try {
      const messages = msgs().slice(-12).map(m => ({ role: m.role, content: m.content }));
      let r;
      if (lib) r = await ask('brainstorm', { messages, library: libraryContext(S.brainstorm.focus) });
      else {
        const c = S.book.chapters.find(c => c.id === S.chapterId) || S.book.chapters[0];
        r = await ask('chat', { messages, before: chapterMarked(c).slice(-3500), earlier: storyExcerpts() });
      }
      const m = { role: 'assistant', content: r.text.trim(), st: {} };
      msgs().push(m); fresh = m; setTimeout(() => { if (fresh === m) fresh = null; }, 1200);
      if ((S.settings.ai.edit || 'off') === 'auto') {
        const idx = msgs().length - 1;
        extractBlocks(m.content).actions.forEach((a, k) => applyOne(m, idx, k, a, true));
      }
    } catch (e) { msgs().pop(); box.value = text; toast(e.message); }
    busy = false;
    if (msgs().length > 40) msgs().splice(0, msgs().length - 40);
    save(); draw();
  }

  function applyOne(m, idx, k, a, silent) {
    const r = applyAction(a, { flush, reload: refresh });
    m.st[k] = r.ok ? 'applied' : 'failed';
    (m.note ||= {})[k] = r.msg;
    if (r.ok) undos.set(`${idx}:${k}`, r.undo);
    if (!silent) { save(); draw(); }
    return r;
  }

  function actionCard(m, idx, k, a) {
    const d = describe(a), st = m.st?.[k] || 'pending';
    const diff = (a.type === 'replace' && d.before) ? [h('div', { class: 'diff del' }, d.before), h('div', { class: 'diff add' }, d.after)] : (d.after ? [h('div', { class: 'diff add' }, d.before ? h('span', { class: 'muted' }, d.before + '\n') : null, d.after)] : []);
    return h('div', { class: `action ${st}` },
      h('div', { class: 'action-h' }, h('span', { class: 'lead', html: icon(d.icon) }), h('b', {}, d.title), st !== 'pending' && h('span', { class: `state-pill ${st}` }, st === 'applied' ? [h('span', { class: 'draw-check', html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>' }), ' Applied'] : st === 'failed' ? 'Not applied' : 'Skipped')),
      d.why && h('div', { class: 't-small muted' }, d.why),
      ...diff,
      m.note?.[k] && st !== 'pending' && h('div', { class: 't-small muted' }, m.note[k]),
      h('div', { class: 'row' },
        st === 'pending' && btn('Apply', () => applyOne(m, idx, k, a), 'tonal', 'check'),
        st === 'pending' && btn('Skip', () => { m.st[k] = 'skipped'; save(); draw(); }, 'text'),
        st === 'applied' && undos.has(`${idx}:${k}`) && btn('Undo', () => { undos.get(`${idx}:${k}`)(); undos.delete(`${idx}:${k}`); m.st[k] = 'skipped'; m.note[k] = 'Undone.'; save(); draw(); }, 'text', 'undo'),
        st === 'applied' && !undos.has(`${idx}:${k}`) && h('span', { class: 't-small muted' }, 'Restore from Version history if needed.')));
  }

  let fresh = null;   // the newest reply, so only it animates in
  function aiMessage(m, idx, isLast) {
    const { text, actions, chips } = extractBlocks(m.content);
    const mode = S.settings.ai.edit || 'off';
    const pending = actions.map((_, k) => m.st?.[k] || 'pending').filter(s => s === 'pending').length;
    return h('div', { class: 'msg ai' + (m === fresh ? ' fresh' : '') },
      h('div', { class: 'avatar', 'aria-hidden': 'true', html: '<div class="bars"><i></i><i></i><i></i></div>' }),
      h('div', { class: 'msg-body' },
        renderMd(text),
        mode !== 'off' && actions.length ? h('div', { class: 'actions' }, actions.map((a, k) => actionCard(m, idx, k, a)),
          pending > 1 && h('div', { class: 'row' }, btn(`Apply all ${pending}`, () => { actions.forEach((a, k) => { if ((m.st?.[k] || 'pending') === 'pending') applyOne(m, idx, k, a, true); }); save(); draw(); }, '', 'check'))) : null,
        h('div', { class: 'row msg-tools' },
          !lib && onInsert && h('button', { class: 'chip sl', onClick: () => onInsert(insertable(m.content)) }, ic('add'), 'Insert at cursor'),
          h('button', { class: 'chip sl', onClick: () => { navigator.clipboard?.writeText(mdToPlain(m.content)); toast('Copied.'); } }, ic('copy'), 'Copy')),
        isLast && chips.length ? h('div', { class: 'row wrap chips' }, chips.map(c => h('button', { class: 'chip sl suggest-chip', onClick: () => send(c) }, c))) : null));
  }

  function draw() {
    const m = msgs();
    drawBar();
    const empty = lib && !S.books.length ? 'Create a book first, or ask me to design one from scratch.' : null;
    log.replaceChildren(...(m.length ? m.map((x, i) => x.role === 'user' ? h('div', { class: 'msg me' }, x.content) : aiMessage(x, i, i === m.length - 1)) :
      [h('div', { class: 'empty' }, h('div', { html: '<div class="bars" style="width:44px"><i></i><i></i><i></i></div>' }),
        h('p', {}, aiReady() ? (lib ? (empty || 'I can see all your books. Ask for ideas, compare projects, find problems, or have me start a new book.') : 'Your co-writer knows your story bible, your outline and your chapters. Ask anything.') : 'Connect an AI in Settings to chat, get live suggestions and plot hole warnings.'),
        !aiReady() ? btn('Open settings', () => go('settings'), 'tonal') : h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, QUICK[scope].map(q => h('button', { class: 'chip sl', onClick: () => send(q) }, q))))]),
      busy && h('div', { class: 'msg ai typing-msg' }, h('div', { class: 'avatar', 'aria-hidden': 'true', html: '<div class="bars"><i></i><i></i><i></i></div>' }), h('div', { class: 'dots' }, h('i'), h('i'), h('i'))));
    requestAnimationFrame(() => log.scrollTop = log.scrollHeight);
  }
  const clear = () => { if (lib) S.brainstorm.messages = []; else S.book.chat = []; save(); draw(); };
  draw();
  /** Put text in the message box (for example a quoted passage) and focus it. */
  const prefill = (text) => { box.value = text; box.dispatchEvent(new Event('input')); setTimeout(() => { box.focus(); box.setSelectionRange(text.length, text.length); }, 60); };
  return { el: root, draw, clear, send, prefill };
}
