// In-app updates. Looks at the newest GitHub release of the repo this build came from, and
// downloads and installs the right file for this device. The logic (versions, picking a file) is pure
// so it can be tested without a browser; the install step talks to Android or the desktop shell.
import { h, ic, icon, btn, sheet, toast } from './lib.js';
import { S, saveSettings, emit } from './state.js';
import { VERSION, REPO } from './version.js';
import { core, isAndroid, isNative } from './bridge.js';

const T = window.__TAURI__;
const NB = window.HyPenNative;
const SIX_HOURS = 6 * 3600e3;

/* ---------- pure helpers live in versions.js ---------- */
import { parseVersion, compareVersions, pickAsset as pickFor, cleanRepo, isNewer as newer, parseReleaseFeed, releaseAssets } from './versions.js';
export { parseVersion, compareVersions, cleanRepo };
export const isNewer = (latest, current = VERSION) => newer(latest, current);
/** Which platform this build runs on. */
export const platform = () => isAndroid ? 'android' : isNative ? (/Win/i.test(navigator.platform) ? 'windows' : 'linux') : 'web';

export const pickAsset = (assets, plat = platform(), env = {}) => pickFor(assets, plat, env);

/* ---------- state ---------- */

export const upd = () => (S.settings.update ||= { repo: '', token: '', auto: true, last: 0 });
export const repoOf = () => cleanRepo(upd().repo) || cleanRepo(REPO);
/** What the last check found: null until checked, else { version, notes, url, asset, found }. */
export const latest = { info: null, error: '', checking: false };

const headers = (token, accept = 'application/vnd.github+json') => ({ Accept: accept, ...(token ? { Authorization: `Bearer ${token}` } : {}) });
const doFetch = (url, opts) => (T?.http?.fetch ? T.http.fetch(url, opts) : fetch(url, opts));

/**
 * A GET that works wherever HyPen runs: Android's own network stack (no browser limits), the desktop shell's
 * HTTP client, or plain fetch in a browser. Resolves { status, text } and never throws on a bad status.
 */
export function plainGet(url, token = '') {
  if (NB?.httpGet) return new Promise((resolve, reject) => {
    const id = 'g' + Math.random().toString(36).slice(2);
    const reg = (window.__nativeGet ||= {});
    const timer = setTimeout(() => { delete reg[id]; reject(new Error('timeout')); }, 20000);
    reg[id] = (status, b64) => { clearTimeout(timer); delete reg[id]; let text = ''; try { text = new TextDecoder().decode(Uint8Array.from(atob(b64 || ''), c => c.charCodeAt(0))); } catch {} resolve({ status, text }); };
    NB.httpGet(url, token || '', id);
  });
  return doFetch(url, { headers: headers(token) }).then(async r => ({ status: r.status, text: await r.text() }));
}

/**
 * Ask GitHub for the newest release. Three routes, so a rate limit or a wrong token never blocks updating:
 * the API with the token, the API without it (a bad token must not break a public repository), and the
 * public release feed. Throws a message a person can act on.
 */
export async function fetchLatest(repo = repoOf(), token = upd().token) {
  if (!repo) throw new Error('No repository set. Add it under Settings → About and updates.');
  const api = `https://api.github.com/repos/${repo}/releases/latest`;
  let status = 0, limited = false, tokenBad = false, offline = false;
  const tryApi = async (tk) => {
    try { const r = await plainGet(api, tk); status = r.status; if (r.status === 200) return JSON.parse(r.text); } catch { offline = true; }
    return null;
  };
  let rel = token ? await tryApi(token) : null;
  if (!rel && token && (status === 401 || status === 403)) tokenBad = status === 401;
  if (!rel) { const first = status; rel = await tryApi(''); if (!token) { limited = first === 403 || status === 403; } else limited = limited || status === 403; }
  if (rel) return rel;
  // The public feed: no token, no rate limit.
  try {
    const r = await plainGet(`https://github.com/${repo}/releases.atom`, token);
    const f = r.status === 200 ? parseReleaseFeed(r.text) : null;
    if (f) return { ...f, assets: releaseAssets(repo, f.tag_name) };
  } catch { offline = true; }
  if (offline && !status) throw new Error('Could not reach GitHub. Check your connection.');
  if (status === 404 || status === 0) throw new Error(token ? `No release found for ${repo}. Check the repository name and the token.` : `No public release found for ${repo}. If the repository is private, add an access token under Settings.`);
  if (tokenBad) throw new Error('GitHub did not accept the access token. Remove it for a public repository, or paste a new one.');
  if (limited) throw new Error('GitHub is limiting requests from this network. Try again in a few minutes.');
  throw new Error(`GitHub answered ${status}.`);
}

/** Turn a GitHub release into what the UI needs. */
export function summarize(rel, plat = platform(), env = {}) {
  const version = String(rel.tag_name || rel.name || '').replace(/^v/i, '');
  return { version, notes: String(rel.body || '').trim(), url: rel.html_url || '', asset: pickAsset(rel.assets, plat, env), found: isNewer(version) };
}

async function desktopEnv() {
  if (!isNative) return {};
  try { return JSON.parse(await T.core.invoke('update_env')); } catch { return {}; }
}

/** Check now. Never throws; the result is in `latest`. */
export async function checkForUpdate({ silent = false } = {}) {
  if (latest.checking) return latest.info;
  latest.checking = true; latest.error = '';
  emit('update');
  try {
    const rel = await fetchLatest();
    latest.info = summarize(rel, platform(), await desktopEnv());
    upd().last = Date.now(); saveSettings();
    if (latest.info.found && silent) toast(`HyPen ${latest.info.version} is ready`, { label: 'Update', onClick: () => updateSheet() });
  } catch (e) {
    latest.error = e.message || String(e);
    if (!silent) toast(latest.error);
  } finally { latest.checking = false; emit('update'); }
  return latest.info;
}

/** Quietly check once shortly after launch, then at most every six hours. */
export function startUpdateChecks() {
  const go = () => { const u = upd(); if (u.auto !== false && repoOf() && Date.now() - (u.last || 0) > SIX_HOURS) checkForUpdate({ silent: true }); };
  setTimeout(go, 8000);
  setInterval(go, SIX_HOURS);
}

/* ---------- install ---------- */

/** Download and install. onProgress(0..100 or -1 for unknown); resolves with 'installing' | 'permission' | 'opened'. */
export async function installUpdate(info, onProgress = () => {}) {
  const plat = platform(), token = upd().token;
  const a = info?.asset;
  if (plat === 'web' || !a) { window.open(info?.url || `https://github.com/${repoOf()}/releases/latest`, '_blank'); return 'opened'; }
  // The API address works for private repositories too; the browser address does not.
  const apiUrl = a.url || a.browser_download_url;
  if (plat === 'android') {
    if (!NB?.installApk) throw new Error('This build cannot install updates itself. Open the release page instead.');
    return new Promise((resolve, reject) => {
      window.__updateProgress = (p) => onProgress(p);
      window.__updateDone = (status, msg) => status === 'error' ? reject(new Error(msg || 'The download failed.')) : resolve(status);
      NB.installApk(apiUrl, token || '');
    });
  }
  // Desktop: download here, write to disk, let the shell start the installer.
  const res = await doFetch(apiUrl, { headers: headers(token, 'application/octet-stream') });
  if (!res.ok) throw new Error(`The download failed (${res.status}).`);
  const total = +res.headers.get('content-length') || a.size || 0;
  const chunks = []; let got = 0;
  if (res.body?.getReader) {
    const rd = res.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); got += value.length; onProgress(total ? Math.min(99, Math.round(got / total * 100)) : -1); }
  } else { const buf = new Uint8Array(await res.arrayBuffer()); chunks.push(buf); got = buf.length; }
  const bytes = new Uint8Array(got); let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.length; }
  const dir = await T.path.downloadDir().catch(() => T.path.tempDir());
  const sep = /[\\]/.test(dir) ? '\\' : '/';
  const path = `${dir.replace(/[\\/]+$/, '')}${sep}${a.name}`;
  await T.fs.writeFile(path, bytes);
  onProgress(100);
  await T.core.invoke('run_update', { path });
  return 'installing';
}

/* ---------- UI ---------- */

/** Small chip describing the state, used in settings and the home banner. */
export const updateLabel = () => latest.checking ? 'Checking…' : latest.error ? 'Could not check' : latest.info?.found ? `Version ${latest.info.version} available` : latest.info ? 'You are up to date' : 'Not checked yet';

export function updateSheet() {
  const body = h('div', { class: 'stack upd' });
  let busy = false, repaint = () => {};
  const progress = h('div', { class: 'upd-bar' }, h('i'));
  const setPct = (p) => { progress.classList.toggle('indet', p < 0); progress.firstChild.style.width = p < 0 ? '40%' : p + '%'; };
  const draw = () => {
    const i = latest.info;
    body.replaceChildren(
      h('div', { class: 'upd-hero' },
        h('span', { class: `upd-ic ${i?.found ? 'new' : ''}`, html: icon(i?.found ? 'download' : 'check') }),
        h('div', { class: 'grow' },
          h('div', { class: 't-title' }, latest.checking ? 'Checking for updates…' : i?.found ? `HyPen ${i.version}` : latest.error ? 'Could not check' : 'You are up to date'),
          h('div', { class: 't-small muted' }, latest.error || `You have ${VERSION}${i && !i.found ? '. This is the newest version.' : ''}`))),
      busy && progress,
      i?.found && i.notes && h('div', { class: 'upd-notes t-small' }, i.notes),
      i?.found && !i.asset && h('p', { class: 't-small muted' }, platform() === 'web' ? 'Open the release page to download it.' : 'This release has no file for your device. Open the release page.'));
  };
  const s = sheet({ title: 'Updates', body, cls: 'upd-sheet', actions: (close) => {
    const row = h('div', { class: 'row wrap grow', style: { justifyContent: 'flex-end' } });
    const paint = () => row.replaceChildren(
      btn('Close', close, 'text'),
      btn('Check again', async () => { await checkForUpdate(); draw(); paint(); }, 'text'),
      latest.info?.found && btn(latest.info.asset && platform() !== 'web' ? 'Download and install' : 'Open release page', async () => {
        if (busy) return; busy = true; setPct(0); draw();
        try {
          const r = await installUpdate(latest.info, setPct);
          if (r === 'permission') toast('Allow installs from HyPen, then come back. The update continues.');
          else if (r === 'installing') toast('Installing…');
        } catch (e) { toast(e.message || 'The update failed.'); }
        busy = false; draw(); paint();
      }));
    repaint = paint; paint(); return row;
  } });
  draw();
  if (!latest.info && !latest.checking) checkForUpdate().then(() => { draw(); repaint(); });
  return s;
}

/** The card on the home screen. Returns null when there is nothing to say. */
export function updateBanner() {
  const i = latest.info;
  if (!i?.found) return null;
  return h('button', { class: 'update-banner sl', onClick: () => updateSheet() },
    h('span', { class: 'upd-ic new', html: icon('download') }),
    h('span', { class: 'grow' }, h('b', {}, `HyPen ${i.version} is available`), h('div', { class: 't-small' }, 'Tap to see what is new and update.')),
    h('span', { class: 'lead', html: icon('chev') }));
}
