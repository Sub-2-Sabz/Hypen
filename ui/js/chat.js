// The chat component. Used by the Assistant tab, the side panel on wide screens and the chat sheet on phones.
import { h, iconBtn, btn, toast, bars } from './lib.js';
import { S, touch } from './state.js';
import { aiReady, ask } from './ai.js';

const QUICK = ['Continue this scene', 'Give me three ways this chapter could end', 'What is my protagonist missing emotionally?', 'Brainstorm a twist I haven’t seen coming'];

/** Short excerpts of every earlier chapter so the model sees the whole story, not just this page. */
function storyExcerpts() {
  const b = S.book, i = b.chapters.findIndex(c => c.id === S.chapterId);
  return b.chapters.slice(0, Math.max(0, i)).map(c => {
    const t = (c.text || '').replace(/\s+/g, ' ').trim();
    return `[${c.title}] ${t.length > 700 ? t.slice(0, 300) + ' … ' + t.slice(-350) : t}`;
  }).join('\n').slice(-6000);
}

/** `onInsert(text)` adds an "Insert" button under replies. `go` opens Settings when no AI is set up. */
export function createChat({ go, onInsert, compact = false }) {
  const root = h('div', { class: `chat ${compact ? 'compact' : ''}` });
  const msgs = () => (S.book.chat ||= []);
  let busy = false;
  const log = h('div', { class: 'chat-log stack' });
  const box = h('textarea', { rows: 1, placeholder: 'Ask about your story', 'aria-label': 'Message', enterkeyhint: 'send',
    onInput: () => { box.style.height = 'auto'; box.style.height = Math.min(140, box.scrollHeight) + 'px'; },
    onKeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); send(); } } });
  const composer = h('div', { class: 'composer' }, box, iconBtn('send', 'Send', () => send(), { style: { background: 'var(--primary)', color: 'var(--on-primary)' } }));
  root.append(log, composer);

  async function send(text = box.value) {
    text = text.trim();
    if (!text || busy) return;
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    box.value = ''; box.style.height = 'auto';
    msgs().push({ role: 'user', content: text });
    busy = true; draw();
    try {
      const c = S.book.chapters.find(c => c.id === S.chapterId) || S.book.chapters[0];
      const r = await ask('chat', { messages: msgs().slice(-12), before: (c.text || '').slice(-3500), earlier: storyExcerpts() });
      msgs().push({ role: 'assistant', content: r.text.trim() });
    } catch (e) { msgs().pop(); box.value = text; toast(e.message); }
    busy = false;
    if (msgs().length > 40) msgs().splice(0, msgs().length - 40);
    touch(); draw();
  }

  function draw() {
    const m = msgs();
    log.replaceChildren(...(m.length ? m.map(x => h('div', { class: `msg ${x.role === 'user' ? 'me' : 'ai'}` }, x.content,
      x.role === 'assistant' && h('div', { class: 'row', style: { marginTop: '6px' } },
        onInsert && h('button', { class: 'chip sl', onClick: () => onInsert(x.content) }, 'Insert at cursor'),
        h('button', { class: 'chip sl', onClick: () => { navigator.clipboard?.writeText(x.content); toast('Copied.'); } }, 'Copy')))) :
      [h('div', { class: 'empty' }, h('div', { html: '<div class="bars" style="width:44px"><i></i><i></i><i></i></div>' }),
        h('p', {}, aiReady() ? 'Your co-writer knows your story bible, your outline and your chapters. Ask anything.' : 'Connect an AI in Settings to chat, get live suggestions and plot hole warnings.'),
        !aiReady() ? btn('Open settings', () => go('settings'), 'tonal') : h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, QUICK.map(q => h('button', { class: 'chip sl', onClick: () => send(q) }, q))))]),
      busy && h('div', { class: 'msg ai' }, bars()));
    requestAnimationFrame(() => log.scrollTop = log.scrollHeight);
  }
  const clear = () => { S.book.chat = []; touch(); draw(); };
  draw();
  return { el: root, draw, clear, send };
}
