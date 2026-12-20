// One call into the Rust core. Inside the app it goes through Tauri IPC;
// in the web build it goes to the hypen-tools server, which runs the same Rust code.
const T = window.__TAURI__;

export async function core(name, args = {}) {
  const payload = JSON.stringify(args);
  let raw;
  if (T?.core) raw = await T.core.invoke('core_call', { name, args: payload });
  else {
    const res = await fetch('/call/' + name, { method: 'POST', body: payload });
    raw = await res.text();
  }
  const r = JSON.parse(raw);
  if (!r.ok) throw new Error(r.error || 'Unknown error');
  return r.data;
}

export const isNative = !!T?.core;

/** Start sharing from this device (desktop). Returns the address the relay listens on. */
export const hostRelay = (port) => core('relay_host', { port });

/** Plain HTTP for AI providers. Native builds use the Rust-free JS fetch too: providers allow CORS. */
export async function httpPost(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers, body });
  return { status: res.status, text: await res.text() };
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const NB = window.HyPenNative; // Android bridge (see src-tauri/android/MainActivity.kt)
export const isAndroid = !!NB || /Android/i.test(navigator.userAgent);

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Where the last save went, for the confirmation message. */
export const lastSave = { where: '' };

/**
 * Save bytes as a file. Tries, in order: the Android Downloads folder, the native save dialog,
 * the share sheet and a plain download. Returns 'saved' | 'shared' | 'cancelled' or throws with
 * the reason every route failed, so the person sees something useful.
 */
export async function saveFile(name, mime, bytes) {
  const failures = [];
  lastSave.where = '';
  if (NB?.saveFile) {
    try {
      const r = String(NB.saveFile(name, mime, bytesToB64(bytes)));
      if (r.startsWith('ok:')) { lastSave.where = r.slice(3); return 'saved'; }
      failures.push(r.replace(/^error:\s*/, ''));
    } catch (e) { failures.push(e.message); }
  }
  if (T?.dialog && T?.fs) {
    try {
      const path = await T.dialog.save({ defaultPath: name });
      if (!path) return 'cancelled';
      await T.fs.writeFile(path, bytes);
      lastSave.where = String(path).split(/[\\/]/).slice(-2).join('/');
      return 'saved';
    } catch (e) { failures.push(String(e?.message || e)); }
  }
  const file = new File([bytes], name, { type: mime });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; failures.push(e.message); }
  }
  try {
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (!failures.length) return 'saved';
  } catch (e) { failures.push(e.message); }
  throw new Error(failures.filter(Boolean).join(' · ') || 'This device would not save the file.');
}

/** Tint the Android status and navigation bars to match the app. No-op elsewhere. */
export function setSystemBars(color, darkText) {
  try { NB?.setBars?.(color, !!darkText); } catch { /* older shell */ }
}

/** Ask for a file. Resolves with the File, or null when the picker is dismissed. */
export function pickFile(accept = '*/*') {
  return new Promise((resolve) => {
    const f = document.createElement('input');
    f.type = 'file'; f.accept = accept; f.style.display = 'none';
    f.addEventListener('change', () => { resolve(f.files[0] || null); f.remove(); });
    f.addEventListener('cancel', () => { resolve(null); f.remove(); });
    document.body.append(f);
    f.click();
  });
}

/** Download bytes from a web address. Native builds use the HTTP plugin because pages like Google Docs block browser fetches. */
export async function httpGetBytes(url) {
  const res = await (T?.http?.fetch ? T.http.fetch(url, { method: 'GET' }) : fetch(url));
  if (!res.ok) throw new Error(`The server answered ${res.status}.`);
  return new Uint8Array(await res.arrayBuffer());
}
export const canFetchLinks = () => !!T?.http?.fetch;

/** GET JSON for model lists. */
export async function httpGetJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { throw new Error(`Unreadable reply (${res.status}).`); }
  if (!res.ok) throw new Error(j?.error?.message || `The service answered ${res.status}.`);
  return j;
}

export async function openUrl(url) {
  if (T?.opener?.openUrl) return T.opener.openUrl(url);
  if (T?.shell?.open) return T.shell.open(url);
  window.open(url, '_blank', 'noopener');
}
