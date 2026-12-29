// The Co-write sheet: write the same chapter with friends. Three ways in, from simplest to most flexible:
// invite friends directly (no server), join with a friend's code, or use a relay server.
import { h, ic, icon, btn, sheet, toast, field, input, textarea } from './lib.js';
import { S, saveSettings, emit } from './state.js';
import { core, isNative } from './bridge.js';
import { startSync, stopSync, syncInfo, startHosting, randomRoom } from './collab.js';
import { createHost, answerInvite, parseIce, canP2P } from './p2p.js';

const localRelay = { send: (body) => core('relay', body) };
const ice = () => parseIce(S.settings.p2p?.ice);

/** Copy text, or hand it to the phone's share sheet when there is one. */
async function shareText(text, title) {
  if (navigator.share) { try { await navigator.share({ title, text }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; } }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
}

const STATE = { waiting: 'Waiting for reply', connected: 'Connected', lost: 'Reconnecting…', closed: 'Left' };

export function coWriteSheet({ ed, page, chapterTitle, flush, renderBar }) {
  let view = { kind: 'home' };       // home | join | reply | invite | relay
  let pendingJoin = null;           // a friend-side connection that is still waiting for the host
  const name = input({ value: S.settings.collabName || '', placeholder: 'Your name', maxlength: 32 });
  const body = h('div', { class: 'stack cw' });
  const rename = () => { const n = name.value.trim() || 'Writer'; S.settings.collabName = n; saveSettings(); return n; };

  const s = sheet({ title: 'Co-write', body, cls: 'cw-sheet', onClose: () => { pendingJoin?.transport.close(); pendingJoin = null; off(); } });
  const redraw = () => draw();
  const off = (() => { const f = () => { if (s.el.isConnected) redraw(); }; document.addEventListener('hypen-sync', f); return () => document.removeEventListener('hypen-sync', f); })();
  const go = (v) => { view = v; draw(); };

  const codeBox = (code) => h('textarea', { class: 'cw-code', readonly: true, rows: 6, 'aria-label': 'Code', onFocus: (e) => e.target.select(), value: code });
  const copyRow = (code, intro) => h('div', { class: 'row wrap' },
    btn('Copy', async () => { const r = await shareText(code, 'HyPen'); toast(r === 'failed' ? 'Press and hold the code to copy it.' : r === 'copied' ? 'Copied.' : 'Sent.'); }, 'tonal', 'copy'),
    navigator.share && btn('Share', async () => { await shareText(`${intro}\n\n${code}`, 'HyPen'); }, 'outlined'));
  const step = (n, text) => h('div', { class: 'cw-step' }, h('span', { class: 'cw-n' }, String(n)), h('div', { class: 'grow' }, text));
  const back = (to = { kind: 'home' }) => btn('Back', () => go(to), 'text');
  const errBox = h('div', { class: 't-small cw-err', role: 'alert' });
  const fail = (e) => { errBox.textContent = e.message || String(e); errBox.hidden = !errBox.textContent; };

  /* ---- start hosting without a server ---- */
  async function hostDirect() {
    if (!canP2P()) return toast('This device cannot make direct connections. Use a relay server.');
    const n = rename();
    try {
      flush();
      const room = randomRoom();
      const hub = createHost({ room, run: (b) => core('relay', b), ice: ice(), onChange: () => { document.dispatchEvent(new Event('hypen-sync')); emit('sync'); } });
      await startSync({ transport: localRelay, room, name: n, editor: ed, page, host: true, title: chapterTitle(), hub, onStop: () => hub.close() });
      renderBar();
      await newInvite();
    } catch (e) { stopSync(); fail(e); }
  }
  async function newInvite() {
    const info = syncInfo(); if (!info?.hub) return;
    go({ kind: 'invite', busy: true });
    try { const inv = await info.hub.invite(); go({ kind: 'invite', ...inv, intro: `${rename()} invited you to write together in HyPen. Open a chapter, tap the ⋯ menu → Co-write → Join with a code, and paste this:` }); }
    catch (e) { go({ kind: 'home' }); fail(e); }
  }

  /* ---- join with a code ---- */
  async function joinNow(text) {
    errBox.textContent = ''; const n = rename();
    try {
      flush();
      const inv = await answerInvite(text, { ice: ice() });
      pendingJoin = inv;
      go({ kind: 'reply', code: inv.code });
      await inv.opened;
      await startSync({ transport: inv.transport, room: inv.room, name: n, editor: ed, page, host: false, title: chapterTitle(), onStop: () => inv.transport.close() });
      pendingJoin = null; renderBar(); toast('Connected. You are writing together.'); s.close();
    } catch (e) { pendingJoin?.transport.close(); pendingJoin = null; go({ kind: 'join' }); fail(e); }
  }

  /* ---- relay server (the original way) ---- */
  async function relayGo(host, url, code) {
    const n = rename();
    try {
      let u = url.trim(), room = host ? randomRoom() : code.trim().toLowerCase();
      if (host && !u) { if (!isNative) throw new Error('Enter the address of a relay server. Desktop builds of HyPen can host one for you.'); u = await startHosting(7878); }
      if (!u) throw new Error('Enter the relay address first.');
      if (!/^https?:\/\//.test(u)) u = 'http://' + u;
      if (!host && room.length < 6) throw new Error('Room codes have at least 6 characters.');
      S.settings.relayUrl = url.trim(); saveSettings(); flush();
      await startSync({ url: u, room, name: n, editor: ed, page, host, title: chapterTitle() });
      renderBar(); go({ kind: 'home' });
    } catch (e) { fail(e); }
  }

  function homeLive(info) {
    const friends = info.hub?.list().filter(g => g.state !== 'closed') || [];
    const names = info.peers || [];
    return [
      h('div', { class: 'cw-live' },
        h('span', { class: `cw-dot ${info.status}` }),
        h('div', { class: 'grow' }, h('b', {}, info.status === 'live' ? 'You are writing together' : info.status === 'offline' ? 'Connection lost' : 'Connecting…'),
          h('div', { class: 't-small muted' }, info.mode === 'p2p-host' ? 'Hosting from this device. Nothing is stored anywhere else.' : info.mode === 'p2p-guest' ? 'Connected directly to the host.' : `Relay server · code ${info.room}`))),
      info.error && h('div', { class: 't-small cw-err' }, info.error),
      h('div', { class: 'cw-people' },
        names.length ? names.map(p => h('span', { class: 'peer' }, h('i', { style: { background: p.color } }), p.name)) : h('span', { class: 'muted t-small' }, 'Nobody else is here yet.')),
      info.mode === 'p2p-host' && h('div', { class: 'stack' },
        friends.length > 0 && h('div', { class: 'cw-friends' }, friends.map(g => h('div', { class: 'cw-friend' },
          h('span', { class: `cw-dot ${g.state === 'connected' ? 'live' : g.state === 'waiting' ? 'connecting' : 'offline'}` }), h('span', { class: 'grow' }, `Friend ${g.n}`, h('span', { class: 't-small muted' }, ` · ${STATE[g.state] || g.state}`)),
          g.state === 'waiting' && btn('Finish', () => go({ kind: 'invite', id: g.id, code: g.code, intro: `${rename()} invited you to write together in HyPen. Open a chapter, tap the ⋯ menu → Co-write → Join with a code, and paste this:` }), 'text'),
          btn('Remove', () => { info.hub.remove(g.id); draw(); }, 'text')))),
        btn('Invite another friend', newInvite, 'tonal', 'add')),
      info.mode === 'relay' && h('div', { class: 'row' }, btn('Copy invite', () => { navigator.clipboard?.writeText(`Join my HyPen chapter. Server: ${info.url} Code: ${info.room}`); toast('Invite copied.'); }, 'tonal', 'copy')),
      h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, btn('Stop co-writing', () => { stopSync(); renderBar(); go({ kind: 'home' }); }, 'text'))];
  }

  function draw() {
    const info = syncInfo();
    errBox.hidden = !errBox.textContent;
    if (info && view.kind === 'home') return body.replaceChildren(...homeLive(info));
    if (view.kind === 'invite') {
      if (view.busy) return body.replaceChildren(h('p', { class: 'muted' }, 'Making an invite…'));
      const reply = textarea({ class: 'cw-code', rows: 3, placeholder: 'Paste your friend’s reply here', autocapitalize: 'off', spellcheck: 'false' });
      return body.replaceChildren(
        step(1, h('div', { class: 'stack' }, h('b', {}, 'Send this invite to your friend'), codeBox(view.code), copyRow(view.code, view.intro))),
        step(2, h('div', { class: 'stack' }, h('b', {}, 'Paste the reply they send back'), reply,
          btn('Connect', async () => { errBox.textContent = ''; try { await syncInfo().hub.accept(view.id, reply.value); toast('Connecting…'); go({ kind: 'home' }); } catch (e) { fail(e); draw(); } }, '', 'check'))),
        errBox, h('div', { class: 'row' }, back()));
    }
    if (view.kind === 'join') {
      const code = textarea({ class: 'cw-code', rows: 4, placeholder: 'Paste the invite here', autocapitalize: 'off', spellcheck: 'false' });
      return body.replaceChildren(
        h('p', { class: 't-small muted' }, 'Ask the host to open Co-write → Invite friends, and send you their invite. Paste it here.'), code, errBox,
        h('div', { class: 'row' }, back(), btn('Continue', () => joinNow(code.value), '', 'check')));
    }
    if (view.kind === 'reply') {
      return body.replaceChildren(
        step(1, h('div', { class: 'stack' }, h('b', {}, 'Send this reply back to the host'), codeBox(view.code), copyRow(view.code, 'Here is my reply for your HyPen invite:'))),
        step(2, h('div', { class: 'row cw-wait' }, h('span', { class: 'spin' }), h('span', { class: 'grow' }, 'Waiting for the host to enter it. Keep this open.'))),
        h('div', { class: 'row' }, btn('Cancel', () => { pendingJoin?.transport.close(); pendingJoin = null; go({ kind: 'join' }); }, 'text')));
    }
    if (view.kind === 'relay') {
      const url = input({ value: S.settings.relayUrl || '', placeholder: 'https://your-relay.example.com or http://192.168.1.20:7878', inputmode: 'url', autocapitalize: 'off' });
      const code = input({ placeholder: 'Room code', autocapitalize: 'off' });
      return body.replaceChildren(
        h('p', { class: 't-small muted' }, 'A relay is a small server everyone connects to. Run one with “hypen-tools relay”, or let a desktop build of HyPen host it on your network.'),
        field('Relay address', url), field('Room code (to join)', code), errBox,
        h('div', { class: 'row wrap' }, back(), btn('Join', () => relayGo(false, url.value, code.value), 'outlined'), btn('Start a room', () => relayGo(true, url.value, ''))));
    }
    const choice = (ico, title, sub, fn, primary) => h('button', { class: `cw-choice sl${primary ? ' primary' : ''}`, onClick: fn },
      h('span', { class: 'cw-ico', html: icon(ico) }), h('span', { class: 'grow' }, h('b', {}, title), h('span', {}, sub)), h('span', { class: 'lead', html: icon('chev') }));
    body.replaceChildren(
      field('Your name', name),
      h('div', { class: 'cw-choices' },
        choice('people', 'Invite friends', 'No server needed. You trade one short code with each friend.', hostDirect, true),
        choice('link', 'Join with a code', 'Paste the invite a friend sent you.', () => go({ kind: 'join' })),
        choice('globe', 'Use a relay server', 'For a private server, or a big group.', () => go({ kind: 'relay' }))),
      errBox,
      h('p', { class: 't-small muted' }, 'Everyone edits the same chapter live and sees each other’s cursors. Direct links work best on Wi-Fi.'));
  }
  draw();
  return s;
}
