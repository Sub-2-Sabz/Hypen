// Assistant tab: chat with the model about the book, and review story checks.
import { h, iconBtn, btn, toast } from './lib.js';
import { S, touch } from './state.js';
import { aiReady, allFindings, storyCheck, onFindings, localContinuity } from './ai.js';
import { createChat } from './chat.js';

export function assistantView(go, openChapter) {
  const root = h('div', { class: 'view' });
  let tab = 'chat';
  const chat = createChat({ go });
  const log = h('div', { class: 'scroll stack', style: { padding: '8px 16px 16px', justifyContent: 'flex-start' } });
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
    root.replaceChildren(h('div', { class: 'appbar' }, h('div', { class: 'title' }, 'Assistant', h('small', {}, aiReady() ? `${S.settings.ai.model}` : 'Not connected')), tab === 'chat' && S.book.chat?.length ? iconBtn('trash', 'Clear chat', () => chat.clear()) : null), tabs, tab === 'chat' ? chat.el : log);
    tab === 'chat' ? chat.draw() : checks();
  };
  onFindings(() => tab === 'checks' && root.isConnected && checks());
  return { el: root, show: draw };
}
