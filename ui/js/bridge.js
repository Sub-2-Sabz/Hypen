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

/** Save bytes as a file: native save dialog, then the share sheet, then a plain download. */
export async function saveFile(name, mime, bytes) {
  if (T?.dialog && T?.fs) {
    const path = await T.dialog.save({ defaultPath: name });
    if (!path) return 'cancelled';
    await T.fs.writeFile(path, bytes);
    return 'saved';
  }
  const file = new File([bytes], name, { type: mime });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'saved';
}

export async function openUrl(url) {
  if (T?.opener?.openUrl) return T.opener.openUrl(url);
  if (T?.shell?.open) return T.shell.open(url);
  window.open(url, '_blank', 'noopener');
}
