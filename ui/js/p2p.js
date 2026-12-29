// Co-writing without a server. One device (the host) keeps the shared room; friends connect straight to it
// over WebRTC data channels. There is no account and nothing to host: each friend swaps one short code with
// the host (an invite, then a reply). The same relay rules as a server run on the host's own device.
//
// The code and message helpers below are pure so they can be tested without a browser.

const enc = new TextEncoder(), dec = new TextDecoder();
export const MAX_FRIENDS = 8;
export const CHUNK = 15000;
const ALLOWED_OPS = new Set(['join', 'push', 'pull', 'leave']);

/* ---------- codes ---------- */

const toB64u = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), c => c.charCodeAt(0));
async function pipe(bytes, Stream) {
  const s = new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** An object as a pasteable code: HYPEN-z.…~ (compressed) or HYPEN-p.…~ (plain, where compression is missing). The ~ marks the end, so text after it is ignored. */
export async function encodeCode(obj) {
  const raw = enc.encode(JSON.stringify(obj));
  if (typeof CompressionStream !== 'undefined') return 'HYPEN-z.' + toB64u(await pipe(raw, CompressionStream)) + '~';
  return 'HYPEN-p.' + toB64u(raw) + '~';
}
/** Find a code in pasted text (people paste it inside a message) and read it. Throws a message a person can act on. */
export async function decodeCode(text) {
  const m = String(text || '').match(/HYPEN-([zp])\.([A-Za-z0-9_\-\s]+?)(?:~|$)/);
  if (!m) throw new Error('That is not a HyPen code. Codes start with HYPEN-.');
  try {
    const bytes = fromB64u(m[2].replace(/\s+/g, ''));
    const raw = m[1] === 'z' ? await pipe(bytes, DecompressionStream) : bytes;
    const o = JSON.parse(dec.decode(raw));
    if (!o || o.v !== 1 || typeof o.sdp !== 'string' || (o.t !== 'offer' && o.t !== 'answer')) throw 0;
    return o;
  } catch { throw new Error('The code looks cut off or changed. Copy it again, all of it.'); }
}

/* ---------- connection helpers ---------- */

export const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
/**
 * "" → the free public helpers (they only help devices find each other; no text passes through them),
 * "none" → same network only, otherwise one server per line: "stun:host" or "turn:host user password".
 */
export function parseIce(text) {
  const t = String(text || '').trim();
  if (!t) return DEFAULT_ICE;
  if (/^none$/i.test(t)) return [];
  const out = [];
  for (const line of t.split(/\n+/)) {
    const [urls, username, ...pw] = line.trim().split(/\s+/);
    if (!/^(stun|turns?):/i.test(urls || '')) continue;
    out.push(username ? { urls, username, credential: pw.join(' ') } : { urls });
  }
  return out.length ? out : DEFAULT_ICE;
}

/** Cut a message into pieces small enough for any browser's data channel. */
export function splitMessage(str, size = CHUNK) {
  if (str.length <= size) return [str];
  const parts = []; for (let i = 0; i < str.length; i += size) parts.push(str.slice(i, i + size));
  return parts;
}
/** Put pieces back together. Feed raw channel strings; get whole messages (objects) out. */
export function assembler() {
  const open = new Map();
  return (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return null; }
    if (!m || m.k !== 'c') return m;
    const a = open.get(m.id) || { n: m.n, parts: [] };
    a.parts[m.i] = m.d; open.set(m.id, a);
    if (a.parts.filter(x => x != null).length < a.n) return null;
    open.delete(m.id);
    try { return JSON.parse(a.parts.join('')); } catch { return null; }
  };
}
const framed = (msg, nextId) => {
  const s = JSON.stringify(msg);
  const parts = splitMessage(s);
  if (parts.length === 1) return parts;
  const id = nextId();
  return parts.map((d, i) => JSON.stringify({ k: 'c', id, i, n: parts.length, d }));
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function sendAll(dc, msg, nextId) {
  for (const f of framed(msg, nextId)) {
    while (dc.bufferedAmount > 1e6) await sleep(30);
    dc.send(f);
  }
}
let chunkSeq = 0;
const nextChunkId = () => ++chunkSeq;

/** Wait until the browser has found its network addresses (or give up waiting after a few seconds). */
function gathered(pc, ms = 5000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(t); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const t = setTimeout(done, ms);
    pc.addEventListener('icegatheringstatechange', check);
  });
}
export const canP2P = () => typeof RTCPeerConnection !== 'undefined';

/* ---------- host ---------- */

/**
 * The host side. `run(body)` handles one relay request (the app passes the local relay), so friends only ever
 * reach the one room that was shared, and only the four relay operations.
 */
export function createHost({ room, run, ice = DEFAULT_ICE, max = MAX_FRIENDS, onChange = () => {} }) {
  const guests = new Map();
  let seq = 0, closed = false;
  const list = () => [...guests.values()].map(g => ({ id: g.id, n: g.n, state: g.state, code: g.code }));

  async function invite() {
    if (!canP2P()) throw new Error('This device cannot make direct connections. Use a relay server instead.');
    if ([...guests.values()].filter(g => g.state !== 'closed').length >= max) throw new Error(`A room holds up to ${max} friends.`);
    const id = 'f' + (++seq);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const dc = pc.createDataChannel('hypen', { ordered: true });
    const g = { id, n: seq, pc, dc, state: 'waiting', code: '' };
    const set = (state) => { if (g.state !== 'closed') { g.state = state; onChange(); } };
    const take = assembler();
    dc.onopen = () => set('connected');
    dc.onclose = () => set('closed');
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) set('closed'); else if (pc.connectionState === 'disconnected') set('lost'); else if (pc.connectionState === 'connected') set('connected'); };
    dc.onmessage = async (e) => {
      const m = take(e.data);
      if (!m || typeof m.id !== 'number') return;
      const b = m.body;
      let reply;
      if (!b || typeof b !== 'object' || !ALLOWED_OPS.has(b.op) || b.room !== room) reply = { id: m.id, err: 'This room does not accept that request.' };
      else { try { reply = { id: m.id, res: await run(b) }; } catch (err) { reply = { id: m.id, err: String(err?.message || err) }; } }
      try { await sendAll(dc, reply, nextChunkId); } catch { /* the friend left */ }
    };
    guests.set(id, g);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    g.code = await encodeCode({ v: 1, t: 'offer', sdp: pc.localDescription.sdp, room });
    onChange();
    return { id, code: g.code };
  }
  async function accept(id, text) {
    const g = guests.get(id);
    if (!g) throw new Error('That invite is no longer open.');
    const p = await decodeCode(text);
    if (p.t !== 'answer') throw new Error('That is an invite code. Paste the reply your friend sent back.');
    try { await g.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }); } catch { throw new Error('That reply does not match this invite. Ask for the reply to this exact invite.'); }
  }
  function remove(id) { const g = guests.get(id); if (!g) return; g.state = 'closed'; try { g.dc.close(); g.pc.close(); } catch {} guests.delete(id); onChange(); }
  function close() { closed = true; for (const id of [...guests.keys()]) remove(id); }
  return { invite, accept, remove, close, list, get closed() { return closed; }, room };
}

/* ---------- friend ---------- */

/**
 * The friend side. Paste the host's invite; get a reply code to send back. `opened` settles when the host has
 * entered it. `transport.send(body)` then carries the editor's requests to the host.
 */
export async function answerInvite(text, { ice = DEFAULT_ICE, timeout = 12000 } = {}) {
  if (!canP2P()) throw new Error('This device cannot make direct connections. Ask the host for a relay server address.');
  const p = await decodeCode(text);
  if (p.t !== 'offer') throw new Error('That is a reply code. Paste the invite the host sent you.');
  const pc = new RTCPeerConnection({ iceServers: ice });
  let dc = null, dead = false;
  const pending = new Map(); let seq = 0;
  const take = assembler();
  const failAll = (why) => { dead = true; for (const { reject, t } of pending.values()) { clearTimeout(t); reject(new Error(why)); } pending.clear(); };
  const opened = new Promise((resolve, reject) => {
    pc.ondatachannel = (e) => {
      dc = e.channel;
      dc.onopen = () => resolve();
      dc.onclose = () => failAll('The host left or the connection dropped.');
      dc.onmessage = (ev) => {
        const m = take(ev.data);
        const w = m && pending.get(m.id);
        if (!w) return;
        pending.delete(m.id); clearTimeout(w.t);
        m.err ? w.reject(new Error(m.err)) : w.resolve(m.res);
      };
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { reject(new Error('Could not connect. A strict network (like some mobile data) can block direct links. Try Wi-Fi, or use a relay server.')); failAll('The connection dropped.'); } };
  });
  opened.catch(() => {});
  try { await pc.setRemoteDescription({ type: 'offer', sdp: p.sdp }); }
  catch { pc.close(); throw new Error('That invite could not be read. Ask for a new one.'); }
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  const code = await encodeCode({ v: 1, t: 'answer', sdp: pc.localDescription.sdp });
  const transport = {
    send(body) {
      if (dead || !dc || dc.readyState !== 'open') return Promise.reject(new Error('Not connected to the host.'));
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => { pending.delete(id); reject(new Error('The host did not answer.')); }, timeout);
        pending.set(id, { resolve, reject, t });
        sendAll(dc, { id, body }, nextChunkId).catch((e) => { pending.delete(id); clearTimeout(t); reject(e); });
      });
    },
    close() { failAll('Closed.'); try { dc?.close(); pc.close(); } catch {} },
  };
  return { code, room: p.room, opened, transport };
}
