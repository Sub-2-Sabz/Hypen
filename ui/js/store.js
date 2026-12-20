// Tiny IndexedDB key-value store: everything stays on the device.
let dbp;
const open = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('hypen', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const run = async (mode, fn) => {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', mode);
    const out = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(out.result);
    tx.onerror = () => rej(tx.error);
  });
};
export const kvGet = (k) => run('readonly', s => s.get(k));
export const kvSet = (k, v) => run('readwrite', s => s.put(v, k));
export const kvDel = (k) => run('readwrite', s => s.delete(k));
export const kvAll = async (prefix) => {
  const db = await open();
  return new Promise((res, rej) => {
    const out = [];
    const c = db.transaction('kv').objectStore('kv').openCursor();
    c.onsuccess = () => { const cur = c.result; if (!cur) return res(out); if (String(cur.key).startsWith(prefix)) out.push(cur.value); cur.continue(); };
    c.onerror = () => rej(c.error);
  });
};
