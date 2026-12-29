// Live collaboration client: polls a relay, merges paragraph edits, shows remote carets.
import { core, hostRelay } from './bridge.js';
import { uid, h } from './lib.js';
import { emit } from './state.js';

const COLORS = ['#d9480f', '#1c7ed6', '#2f9e44', '#9c36b5', '#c2255c', '#e67700'];
let live = null;
export const syncInfo = () => live && { room: live.room, url: live.url, peers: live.peers, status: live.status, error: live.error, mode: live.mode, hub: live.hub };

const sig = (ps) => ps.map(p => p.id + '\u0001' + p.h).join('\u0002');

export function randomRoom() {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 8 }, () => a[Math.floor(Math.random() * a.length)]).join('');
}

export async function startHosting(port = 7878) {
  const addr = await hostRelay(port);
  return `http://${addr}`;
}

export function stopSync() {
  if (!live) return;
  const s = live;
  clearInterval(s.timer);
  s.flags?.remove();
  live = null;
  // Say goodbye, then drop any direct connections.
  Promise.resolve(s.send({ op: 'leave' })).catch(() => {}).finally(() => { try { s.onStop?.(); } catch {} });
  emit('sync');
}

/** Join (or create) a room for this editor. `host` seeds the room with the local text. */
export async function startSync({ url, transport, room, name, editor, page, host, title, hub, onStop }) {
  stopSync();
  const client = uid();
  const color = COLORS[Math.abs([...client].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % COLORS.length];
  const base = url ? url.replace(/\/+$/, '') : '';
  const meta = new Map();
  const s = live = { room, url: base, client, peers: [], status: 'connecting', version: 0, lastSynced: [], flags: h('div', { class: 'flags' }), mode: transport ? (hub ? 'p2p-host' : 'p2p-guest') : 'relay', hub, onStop, send: null };
  page.append(s.flags);

  const stamp = (p) => { const m = meta.get(p.id); if (m && m.h === p.h) return m.ts; const ts = Date.now(); meta.set(p.id, { h: p.h, ts }); return ts; };
  const wire = (ps) => ps.map(p => ({ id: p.id, h: p.h, ts: stamp(p), by: client }));
  // One way in and out: a relay server over HTTP, the local relay, or a direct link to the host.
  const send = async (body) => {
    const msg = { room, client, name, color, ...body };
    let j;
    if (transport) j = await transport.send(msg);
    else { const res = await fetch(base + '/rpc', { method: 'POST', body: JSON.stringify(msg) }); j = await res.json(); }
    if (!j || !j.ok) throw new Error(j?.error || 'Sync failed');
    return j;
  };
  const rpc = send;
  s.send = send;
  const cursor = () => {
    const off = editor.hasSelection() ? editor.caretOffset() : null;
    const sel = getSelection();
    if (off == null) return undefined;
    let n = sel.anchorNode; while (n && n.parentNode !== editor.body) n = n.parentNode;
    return n ? { para: n.getAttribute('data-id'), offset: sel.anchorOffset } : undefined;
  };

  const adopt = (res, sentVersion, sent) => {
    s.version = res.version;
    return res.paras.map(p => { meta.set(p.id, { h: p.h, ts: p.ts }); return p; });
  };
  const reconcile = async (res, sentVersion, sent) => {
    if (!res.paras) return;
    const server = adopt(res);
    const cur = editor.paras();
    if (editor.version !== sentVersion) {
      const merged = await core('sync_merge', { base: sent, ours: wire(cur), theirs: server });
      editor.applyParas(merged);
    } else if (sig(server) !== sig(cur)) editor.applyParas(server);
    s.lastSynced = server.map(p => ({ id: p.id, h: p.h }));
  };

  try {
    const local = editor.paras();
    const res = await rpc({ op: 'join', title, paras: host ? wire(local) : undefined });
    s.status = 'live';
    if (host) { s.version = res.version; s.lastSynced = local; res.paras.forEach(p => meta.set(p.id, { h: p.h, ts: p.ts })); }
    else await reconcile(res, editor.version, wire(local));
  } catch (e) { live = null; throw e; }

  let busy = false;
  const tick = async () => {
    if (busy || live !== s) return;
    busy = true;
    try {
      const local = editor.paras();
      const v = editor.version;
      const sent = wire(local);
      const changed = sig(local) !== sig(s.lastSynced);
      const res = await rpc(changed ? { op: 'push', base: s.version, paras: sent, cursor: cursor() } : { op: 'pull', since: s.version, cursor: cursor() });
      s.peers = res.peers || [];
      s.status = 'live'; s.error = null;
      await reconcile(res, v, sent);
      drawFlags(editor, page, s);
    } catch (e) { s.status = 'offline'; s.error = e.message; }
    busy = false;
    emit('sync');
  };
  s.timer = setInterval(tick, 1000);
  editor.addEventListener('change', () => { if (live === s) clearTimeout(s.nudge), s.nudge = setTimeout(tick, 350); });
  emit('sync');
  return s;
}

function drawFlags(editor, page, s) {
  s.flags.replaceChildren();
  const pr = page.getBoundingClientRect();
  for (const p of s.peers) {
    const el = editor.body.querySelector(`[data-id="${CSS.escape(p.para || '')}"]`);
    if (!el) continue;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node = w.nextNode(), left = p.offset, last = null;
    while (node) { last = node; if (left <= node.data.length) break; left -= node.data.length; node = w.nextNode(); }
    const r = new Range();
    if (last) { r.setStart(last, Math.min(left, last.data.length)); r.collapse(true); } else r.selectNodeContents(el);
    const rect = (r.getClientRects()[0] || el.getBoundingClientRect());
    s.flags.append(h('div', { class: 'caret-flag', style: { left: rect.left - pr.left + 'px', top: rect.top - pr.top + 'px', height: (rect.height || 20) + 'px', background: p.color } }, h('span', { style: { background: p.color } }, p.name)));
  }
}
