// Thin wrapper over Tauri's invoke. In a plain browser (npm run dev) the store
// falls back to localStorage so the UI can be worked on without the Rust side.
const native = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
let core;

const ls = {
  get: (c, i) => JSON.parse(localStorage.getItem(`${c}/${i}`) || 'null'),
  put: (c, i, v, m) => {
    localStorage.setItem(`${c}/${i}`, JSON.stringify(v));
    if (m) localStorage.setItem(`${c}/${i}.meta`, JSON.stringify(m));
  },
  del: (c, i) => { localStorage.removeItem(`${c}/${i}`); localStorage.removeItem(`${c}/${i}.meta`); },
  list: (c) => Object.keys(localStorage)
    .filter((k) => k.startsWith(`${c}/`) && k.endsWith('.meta'))
    .map((k) => ({ ...JSON.parse(localStorage.getItem(k)), id: k.slice(c.length + 1, -5) })),
};

const mock = {
  store_get: ({ col, id }) => ls.get(col, id),
  store_put: ({ col, id, value, meta }) => ls.put(col, id, value, meta),
  store_del: ({ col, id }) => ls.del(col, id),
  store_list: ({ col }) => ls.list(col),
  autocorrect_word: () => null,
  format_blocks: ({ blocks }) => blocks.map(() => []),
};

export async function invoke(cmd, args = {}) {
  if (native) {
    core ||= await import('@tauri-apps/api/core');
    return core.invoke(cmd, args);
  }
  if (mock[cmd]) return mock[cmd](args);
  throw new Error(`"${cmd}" needs the desktop/mobile app (run: npm run tauri dev)`);
}
export const isNative = native;
