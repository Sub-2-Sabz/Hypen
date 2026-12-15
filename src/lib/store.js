// App state + persistence. Project metadata/planner live in one small document;
// every chapter is its own document so typing only rewrites the chapter you are in.
import { invoke } from './ipc.js';
import { uid, debounce } from './ui.js';

export const DEFAULT_SETTINGS = {
  theme: 'system',
  seed: '#4355B9',
  autocorrect: true,
  caps: true,
  extra: {}, // custom autocorrect pairs { "teh": "the" }
  ai: {
    provider: 'anthropic', model: 'claude-sonnet-5-5', key: '', baseUrl: '',
    ghost: true, check: true, idleMs: 1400,
  },
};

export const S = { project: null, chapterId: null, settings: structuredClone(DEFAULT_SETTINGS) };

const bus = new EventTarget();
export const emit = (n, d) => bus.dispatchEvent(new CustomEvent(n, { detail: d }));
export const on = (n, f) => { const fn = (e) => f(e.detail); bus.addEventListener(n, fn); return () => bus.removeEventListener(n, fn); };

const today = () => new Date().toISOString().slice(0, 10);

// ---- settings ----
export async function loadSettings() {
  const saved = await invoke('store_get', { col: 'settings', id: 'main' }).catch(() => null);
  if (saved) S.settings = { ...DEFAULT_SETTINGS, ...saved, ai: { ...DEFAULT_SETTINGS.ai, ...saved.ai } };
  return S.settings;
}
export const saveSettings = () => invoke('store_put', { col: 'settings', id: 'main', value: S.settings });

// ---- projects ----
export const listProjects = async () => (await invoke('store_list', { col: 'projects' })).sort((a, b) => b.updated - a.updated);

const blankPlanner = () => ({ synopsis: '', goalDaily: 500, goalTotal: 80000, beats: [], characters: [], world: [], tasks: [], stats: {} });

export async function createProject(title, author = '') {
  const id = uid();
  const first = { id: uid(), title: 'Chapter 1', words: 0 };
  const p = { id, title: title || 'Untitled novel', author, chapters: [first], planner: blankPlanner(), rr: {}, updated: Date.now() };
  await invoke('store_put', { col: 'chapters', id: `${id}_${first.id}`, value: { html: '' }, meta: { title: first.title } });
  await invoke('store_put', { col: 'projects', id, value: p, meta: metaOf(p) });
  return id;
}

const metaOf = (p) => ({ title: p.title, author: p.author, updated: p.updated, words: p.chapters.reduce((a, c) => a + (c.words || 0), 0), chapters: p.chapters.length });

export async function openProject(id) {
  const p = await invoke('store_get', { col: 'projects', id });
  if (!p) throw new Error('Project not found');
  p.planner = { ...blankPlanner(), ...p.planner };
  S.project = p;
  S.chapterId = p.chapters[0]?.id ?? null;
  chapterCache.clear();
  emit('project');
  return p;
}

export async function deleteProject(id) {
  const p = await invoke('store_get', { col: 'projects', id });
  for (const c of p?.chapters ?? []) await invoke('store_del', { col: 'chapters', id: `${id}_${c.id}` });
  await invoke('store_del', { col: 'projects', id });
}

export const closeProject = async () => { await flush(); S.project = null; S.chapterId = null; emit('project'); };

const writeProject = async () => {
  const p = S.project;
  if (!p) return;
  p.updated = Date.now();
  emit('save', 'saving');
  try {
    await invoke('store_put', { col: 'projects', id: p.id, value: p, meta: metaOf(p) });
    emit('save', 'saved');
  } catch (e) { emit('save', 'error'); console.error(e); }
};
export const saveProject = debounce(writeProject, 800);

// ---- chapters ----
const chapterCache = new Map();
const key = (cid) => `${S.project.id}_${cid}`;
export const chapter = () => S.project.chapters.find((c) => c.id === S.chapterId);

export async function loadChapter(cid) {
  if (!chapterCache.has(cid)) {
    const d = await invoke('store_get', { col: 'chapters', id: key(cid) });
    chapterCache.set(cid, d?.html ?? '');
  }
  return chapterCache.get(cid);
}

let pending = null; // { cid, html, words }
const writeChapter = async () => {
  if (!pending || !S.project) return;
  const { cid, html, words } = pending;
  pending = null;
  const c = S.project.chapters.find((x) => x.id === cid);
  if (!c) return;
  emit('save', 'saving');
  try {
    await invoke('store_put', { col: 'chapters', id: key(cid), value: { html }, meta: { title: c.title } });
    emit('save', 'saved');
  } catch (e) { emit('save', 'error'); console.error(e); }
  chapterCache.set(cid, html);
  // count words written today (only forward progress)
  const delta = words - (c.words || 0);
  if (delta > 0) {
    const st = S.project.planner.stats;
    st[today()] = (st[today()] || 0) + delta;
  }
  c.words = words;
  emit('stats');
  saveProject();
};
const saveChapterSoon = debounce(writeChapter, 1000);

export function touchChapter(html, words) {
  if (!S.chapterId) return;
  pending = { cid: S.chapterId, html, words };
  chapterCache.set(S.chapterId, html);
  saveChapterSoon();
}

export const hooks = { pull: null }; // the editor registers a function that hands over unsaved text

export async function flush() {
  hooks.pull?.();
  saveChapterSoon.flush();
  saveProject.flush();
  await writeChapter();
  await writeProject();
}

export async function addChapter(title, html = '') {
  const c = { id: uid(), title: title || `Chapter ${S.project.chapters.length + 1}`, words: 0 };
  S.project.chapters.push(c);
  await invoke('store_put', { col: 'chapters', id: key(c.id), value: { html }, meta: { title: c.title } });
  chapterCache.set(c.id, html);
  saveProject();
  emit('chapters');
  return c.id;
}

export async function deleteChapter(cid) {
  const cs = S.project.chapters;
  if (cs.length < 2) return false;
  const i = cs.findIndex((c) => c.id === cid);
  cs.splice(i, 1);
  await invoke('store_del', { col: 'chapters', id: key(cid) });
  chapterCache.delete(cid);
  if (S.chapterId === cid) S.chapterId = cs[Math.max(0, i - 1)].id;
  saveProject();
  emit('chapters');
  emit('chapter');
  return true;
}

export function moveChapter(cid, dir) {
  const cs = S.project.chapters;
  const i = cs.findIndex((c) => c.id === cid);
  const j = i + dir;
  if (j < 0 || j >= cs.length) return;
  [cs[i], cs[j]] = [cs[j], cs[i]];
  saveProject();
  emit('chapters');
}

export function renameChapter(cid, title) {
  const c = S.project.chapters.find((x) => x.id === cid);
  if (c) { c.title = title; saveProject(); emit('chapters'); }
}

export async function selectChapter(cid) {
  await flush();
  S.chapterId = cid;
  emit('chapter');
}

export async function allChapterHtml() {
  await flush();
  const out = [];
  for (const c of S.project.chapters) out.push({ id: c.id, title: c.title, html: await loadChapter(c.id) });
  return out;
}

// ---- version history (per chapter) ----
export const snapshot = async (html) => {
  const id = `${S.project.id}_${S.chapterId}_${Date.now()}`;
  await invoke('store_put', { col: 'versions', id, value: { html }, meta: { title: chapter().title, ts: Date.now(), cid: S.chapterId, pid: S.project.id } });
};
export const listSnapshots = async () =>
  (await invoke('store_list', { col: 'versions' })).filter((v) => v.pid === S.project.id && v.cid === S.chapterId).sort((a, b) => b.ts - a.ts);
export const loadSnapshot = async (id) => (await invoke('store_get', { col: 'versions', id }))?.html ?? '';

// Mobile OSes can kill the app without warning, so save when it goes to background.
document.addEventListener('visibilitychange', () => { if (document.hidden && S.project) flush(); });
addEventListener('pagehide', () => { if (S.project) flush(); });
