// Assistant tab: chat with the model about the book, and review story checks.
import { h, ic, icon, iconBtn, btn, toast, fmt, bars } from './lib.js';
import { S, touch, bibleText } from './state.js';
import { aiReady, ask, allFindings, storyCheck, localContinuity, onFindings, findings } from './ai.js';

const QUICK = ['Continue this scene', 'Give me three ways this chapter could end', 'What is my protagonist missing emotionally?', 'Brainstorm a twist I haven’t seen coming'];

export function assistantView(go, openChapter) {
  const root = h('div', { class: 'view' });
  let tab = 'chat', busy = false;
  const msgs = () => (S.book.chat ||= []);
  const log = h('div', { class: 'scroll stack', style: { padding: '8px 16px 16px', justifyContent: 'flex-start' } });
  const box = h('textarea', { rows: 1, placeholder: 'Ask about your story', 'aria-label': 'Message', enterkeyhint: 'send', onInput: () => { box.style.height = 'auto'; box.style.height = Math.min(140, box.scrollHeight) + 'px'; }, onKeydown: e => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(hover:hover)').matches) { e.preventDefault(); send(); } } });
  const send = async (text = box.value) => {
    text = text.trim();
    if (!text || busy) return;
    if (!aiReady()) return toast('Add an AI key in Settings first.');
    box.value = ''; box.style.height = 'auto';
    msgs().push({ role: 'user', content: text });
    busy = true; drawLog();
    try {
      const c = S.book.chapters.find(c => c.id === S.chapterId) || S.book.chapters[0];
      const r = await ask('chat', { messages: msgs().slice(-12), before: c.text || '' });
      msgs().push({ role: 'assistant', content: r.text.trim() });
    } catch (e) { msgs().pop(); box.value = text; toast(e.message); }
    busy = false; if (msgs().length > 40) msgs().splice(0, msgs().length - 40);
    touch(); drawLog();
  };
  function drawLog() {
    if (tab !== 'chat') return;
    const m = msgs();
    log.replaceChildren(...(m.length ? m.map(x => h('div', { class: `msg ${x.role === 'user' ? 'me' : 'ai'}` }, x.content,
      x.role === 'assistant' && h('div', { class: 'row', style: { marginTop: '6px' } }, h('button', { class: 'chip sl', onClick: () => { navigator.clipboard?.writeText(x.content); toast('Copied.'); } }, 'Copy')))) :
      [h('div', { class: 'empty' }, h('div', { style: { width: '44px', color: 'var(--on-var)' }, html: '<div class="bars" style="width:44px"><i></i><i></i><i></i></div>' }),
        h('p', {}, aiReady() ? 'Your co-writer knows your story bible and this chapter. Ask anything.' : 'Connect an AI in Settings to chat, get live suggestions and plot hole warnings.'),
        !aiReady() ? btn('Open settings', () => go('settings'), 'tonal') : h('div', { class: 'row wrap', style: { justifyContent: 'center' } }, QUICK.map(q => h('button', { class: 'chip sl', onClick: () => send(q) }, q))))]),
      busy && h('div', { class: 'msg ai' }, bars()));
    requestAnimationFrame(() => log.scrollTop = log.scrollHeight);
  }
  function checks() {
    const list = allFindings();
    log.replaceChildren(h('div', { class: 'stack' },
      h('p', { class: 't-small muted' }, aiReady() ? 'HyPen checks as you write. Run a full pass over the current chapter any time.' : 'Offline checks compare your chapters with the story bible. Add an AI key in Settings to catch plot holes too.'),
      h('div', { class: 'row wrap' }, btn('Check this chapter', async () => { if (!aiReady()) return toast('Add an AI key in Settings first.'); toast('Checking…'); try { const l = await storyCheck({}); toast(l.length ? `${l.length} to review.` : 'No problems found.'); } catch (e) { toast(e.message); } }, 'tonal', 'ai'), btn('Recheck bible', async () => { await localContinuity(); toast('Done.'); }, 'outlined')),
      list.length ? h('div', { class: 'card outlined list' }, list.map(f => h('button', { class: 'issue sl', onClick: () => { const c = S.book.chapters[f.chapter]; if (c) openChapter(c.id); } }, h('i', { class: `dot ${f.level === 'error' ? 'error' : f.level === 'info' ? 'info' : 'warn'}` }),
        h('div', { class: 'grow' }, f.msg, f.quote && h('div', { class: 't-small muted', style: { fontFamily: 'var(--serif)' } }, `“${f.quote}”`), f.fix && h('div', { class: 't-small' }, 'Try: ' + f.fix), h('div', { class: 't-label muted' }, `${S.book.chapters[f.chapter]?.title || ''} · ${f.src === 'ai' ? 'AI' : 'story bible'}`))))) : h('div', { class: 'empty' }, h('p', {}, 'Nothing flagged. Keep writing.'))));
  }
  const draw = () => {
    const tabs = h('div', { class: 'seg', style: { margin: '0 16px 8px' } }, [['chat', 'Chat'], ['checks', 'Story checks']].map(([k, l]) => h('button', { 'aria-pressed': String(tab === k), onClick: () => { tab = k; draw(); } }, l, k === 'checks' && allFindings().length ? ` (${allFindings().length})` : '')));
    root.replaceChildren(h('div', { class: 'appbar' }, h('div', { class: 'title' }, 'Assistant', h('small', {}, aiReady() ? `${S.settings.ai.model}` : 'Not connected')), tab === 'chat' && S.book.chat?.length ? iconBtn('trash', 'Clear chat', () => { S.book.chat = []; touch(); drawLog(); }) : null), tabs, log,
      tab === 'chat' && h('div', { class: 'composer' }, box, iconBtn('send', 'Send', () => send(), { style: { background: 'var(--primary)', color: 'var(--on-primary)' } })));
    tab === 'chat' ? drawLog() : checks();
  };
  onFindings(() => tab === 'checks' && root.isConnected && checks());
  return { el: root, show: draw };
}
