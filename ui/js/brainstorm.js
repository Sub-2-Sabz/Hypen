// Brainstormer: a chat in the main menu that can see every book in the library.
import { h, iconBtn, ic, confirmSheet } from './lib.js';
import { S } from './state.js';
import { createChat } from './chat.js';
import { aiReady } from './ai.js';

export function brainstormView(go) {
  const root = h('div', { class: 'view brain-view' });
  let chat;
  const show = () => {
    chat ||= createChat({ go, scope: 'library', refresh: () => { /* library views redraw on show */ } });
    const has = S.brainstorm.messages.length > 0;
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', () => go('library')),
        h('div', { class: 'title' }, 'Brainstormer', h('small', {}, aiReady() ? `Sees all ${S.books.length} of your books · ${S.settings.ai.model}` : 'Not connected')),
        has ? iconBtn('trash', 'Clear conversation', async () => { if (await confirmSheet('Clear this conversation?', 'Your books are not affected.', 'Clear')) { chat.clear(); show(); } }) : null),
      h('div', { class: 'wide chat-wrap' }, chat.el));
    chat.draw();
  };
  return { el: root, show };
}
