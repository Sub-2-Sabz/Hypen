import './style.css';
import { h, ic, iconBtn, toast, dialog, field, debounce } from './lib/ui.js';
import { applyAppTheme, onSystemTheme } from './lib/theme.js';
import {
  S, on, loadSettings, listProjects, createProject, openProject, deleteProject, closeProject,
  chapter, loadChapter, touchChapter, selectChapter, addChapter, deleteChapter, moveChapter, renameChapter,
  saveProject, hooks, snapshot, listSnapshots, loadSnapshot,
} from './lib/store.js';
import { createEditor, toolbar, findBar, loadContent } from './lib/editor.js';
import { aiPanel } from './lib/ai.js';
import { plannerView } from './lib/planner.js';
import { exportDialog, royalRoadDialog, importFile } from './lib/publish.js';
import { settingsDialog } from './lib/settings.js';

const app = document.getElementById('app');
let view = 'write';
let editor = null;

// ---------------- library (home) ----------------
async function home() {
  const projects = await listProjects();
  const imp = h('input', { type: 'file', accept: '.docx,.txt,.md,.html,.htm', hidden: true });
  imp.onchange = async () => {
    const f = imp.files[0];
    if (!f) return;
    const id = await createProject(f.name.replace(/\.[^.]+$/, ''));
    await openProject(id);
    await importFile(f);
  };
  const newBook = () => {
    const t = field('Title', ''), a = field('Author', '');
    dialog('New novel', h('div', { class: 'form' }, t, a), [{ label: 'Cancel' }, { label: 'Create', fn: async () => { await openProject(await createProject(t.value.trim(), a.value.trim())); } }]);
  };
  app.replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-h' }, h('img', { src: '/logo.png', alt: '', class: 'logo' }), h('h1', {}, 'HyPen'), h('span', { class: 'grow' }), iconBtn('settings', 'Settings', settingsDialog)),
    h('p', { class: 'tag' }, 'Write the novel. Let the machine watch the plot.'),
    h('div', { class: 'row' }, h('md-filled-button', { onClick: newBook }, ic('add'), 'New novel'), h('md-outlined-button', { onClick: () => imp.click() }, ic('upload_file'), 'Import .docx / .txt'), imp),
    projects.length ? h('div', { class: 'cardgrid' }, projects.map((p) => h('div', { class: 'card book', onClick: () => openProject(p.id) },
      h('h3', {}, p.title), h('p', { class: 'muted' }, `${(p.words || 0).toLocaleString()} words · ${p.chapters || 0} chapters`),
      h('p', { class: 'muted' }, new Date(p.updated).toLocaleDateString()),
      h('button', { class: 'tb del', title: 'Delete', onClick: (e) => { e.stopPropagation(); if (confirm(`Delete "${p.title}" forever?`)) deleteProject(p.id).then(home); } }, ic('delete')))))
      : h('p', { class: 'muted empty' }, 'No novels yet. Start one, or import a manuscript.')));
}

// ---------------- shell ----------------
function shell() {
  const p = S.project;
  const save = h('span', { class: 'save' }, 'Saved');
  unsub();
  sub('save', (s) => { save.textContent = s === 'saving' ? 'Saving…' : s === 'error' ? 'Save failed' : 'Saved'; save.classList.toggle('bad', s === 'error'); });
  const title = h('input', { class: 'title-in', value: p.title, 'aria-label': 'Novel title' });
  title.oninput = () => { p.title = title.value; saveProject(); };
  const main = h('main', { class: 'main' });

  const draw = () => {
    editor?.destroy(); editor = null;
    aiPanelEl?.cleanup?.(); aiPanelEl = null;
    if (onKey) removeEventListener('keydown', onKey); onKey = null;
    main.replaceChildren(view === 'write' ? writeView() : plannerView());
    rail.querySelectorAll('.rail-i').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  };
  const nav = (v, icon, label) => h('button', { class: 'rail-i', 'data-v': v, onClick: () => { view = v; draw(); } }, h('span', { class: 'pill' }, ic(icon)), h('span', {}, label));
  const rail = h('nav', { class: 'rail' }, nav('write', 'edit_note', 'Write'), nav('plan', 'dashboard', 'Plan'));

  const history = () => versionsDialog();
  app.replaceChildren(h('div', { class: 'shell' },
    h('header', { class: 'top' },
      iconBtn('arrow_back', 'Library', async () => { await closeProject(); }),
      iconBtn('menu', 'Chapters', () => document.body.classList.toggle('ch-open'), { class: 'only-small' }),
      title, h('span', { class: 'grow' }), save,
      iconBtn('history', 'Version history', history),
      iconBtn('auto_awesome', 'AI assistant', () => document.body.classList.toggle('ai-open')),
      h('md-filled-tonal-button', { onClick: exportDialog }, ic('download'), h('span', { class: 'hide-small' }, 'Export')),
      h('md-filled-button', { onClick: royalRoadDialog }, ic('cloud_upload'), h('span', { class: 'hide-small' }, 'Royal Road')),
      iconBtn('settings', 'Settings', settingsDialog)),
    rail, main));
  draw();
  sub('chapter', () => { if (view === 'write') loadIntoEditor(); });
}

// ---------------- write view ----------------
let loadIntoEditor = () => {};
let subs = [];
let aiPanelEl = null;
let onKey = null;
const sub = (...a) => subs.push(on(...a));
const unsub = () => { subs.splice(0).forEach((f) => f()); aiPanelEl?.cleanup?.(); aiPanelEl = null; if (onKey) removeEventListener('keydown', onKey); onKey = null; };

function writeView() {
  const holder = h('div', { class: 'paper' });
  const words = h('span', {}), chars = h('span', {}), read = h('span', {}), goal = h('span', { class: 'goalchip' });
  const stat = debounce(() => {
    if (!editor) return;
    const cc = editor.storage.characterCount;
    const w = cc.words();
    words.textContent = `${w.toLocaleString()} words`;
    chars.textContent = `${cc.characters().toLocaleString()} chars`;
    read.textContent = `${Math.max(1, Math.round(w / 230))} min read`;
    const t = S.project.planner.stats[new Date().toISOString().slice(0, 10)] || 0;
    goal.textContent = `Today ${t.toLocaleString()} / ${S.project.planner.goalDaily}`;
  }, 250);

  let dirty = false;
  const pull = () => { if (dirty && editor) { dirty = false; touchChapter(editor.getHTML(), editor.storage.characterCount.words()); } };
  hooks.pull = pull;
  const pullSoon = debounce(pull, 600);

  editor = createEditor(holder, { onUpdate: () => { dirty = true; pullSoon(); stat(); } });
  const find = findBar(editor);
  const ai = aiPanelEl = aiPanel(editor);
  onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'f' && editor) { e.preventDefault(); find.open(); } };
  addEventListener('keydown', onKey);

  loadIntoEditor = async () => {
    if (!editor || !S.chapterId) return;
    loadContent(editor, await loadChapter(S.chapterId));
    dirty = false; stat(); renderChapters();
    document.body.classList.remove('ch-open');
    document.querySelector('.scroll')?.scrollTo(0, 0);
  };

  // chapter list
  const list = h('div', { class: 'ch-list' });
  const renderChapters = () => {
    list.replaceChildren(...S.project.chapters.map((c) => {
      const item = h('div', { class: 'ch' + (c.id === S.chapterId ? ' on' : ''), onClick: () => c.id !== S.chapterId && selectChapter(c.id) },
        h('div', { class: 'ch-t' }, c.title), h('div', { class: 'ch-w' }, `${(c.words || 0).toLocaleString()} words`),
        h('div', { class: 'ch-a' },
          h('button', { class: 'tb', title: 'Rename', onClick: (e) => { e.stopPropagation(); const t = prompt('Chapter title', c.title); if (t?.trim()) renameChapter(c.id, t.trim()); } }, ic('draw')),
          h('button', { class: 'tb', title: 'Move up', onClick: (e) => { e.stopPropagation(); moveChapter(c.id, -1); } }, ic('keyboard_arrow_up')),
          h('button', { class: 'tb', title: 'Move down', onClick: (e) => { e.stopPropagation(); moveChapter(c.id, 1); } }, ic('keyboard_arrow_down')),
          h('button', { class: 'tb', title: 'Delete', onClick: async (e) => { e.stopPropagation(); if (S.project.chapters.length > 1 && confirm(`Delete "${c.title}"?`)) await deleteChapter(c.id); else if (S.project.chapters.length < 2) toast('A novel needs at least one chapter'); } }, ic('delete'))));
      return item;
    }));
  };
  const offs = [on('chapters', renderChapters), on('stats', stat)];
  const baseCleanup = ai.cleanup;
  ai.cleanup = () => { baseCleanup(); offs.forEach((f) => f()); };

  const chapters = h('aside', { class: 'chapters' },
    h('div', { class: 'ch-head' }, h('b', {}, 'Chapters'), h('span', { class: 'grow' }), iconBtn('add', 'New chapter', async () => { await selectChapter(await addChapter()); })), list);

  const el = h('div', { class: 'write' }, chapters,
    h('section', { class: 'docarea' }, toolbar(editor, find), find,
      h('div', { class: 'scroll' }, holder),
      h('footer', { class: 'status' }, words, chars, read, h('span', { class: 'grow' }), goal)),
    ai);
  queueMicrotask(loadIntoEditor);
  return el;
}

async function versionsDialog() {
  if (view !== 'write' || !editor) return toast('Open a chapter in Write view first');
  await snapshot(editor.getHTML());
  const snaps = await listSnapshots();
  dialog('Version history', h('div', { class: 'form' },
    h('p', { class: 'muted' }, 'A version of this chapter was just saved. Restore replaces the chapter text.'),
    snaps.map((s) => h('div', { class: 'row ver' }, h('span', {}, new Date(s.ts).toLocaleString()),
      h('md-text-button', { onClick: async () => { await snapshot(editor.getHTML()); loadContent(editor, await loadSnapshot(`${S.project.id}_${s.cid}_${s.ts}`)); editor.commands.focus(); toast('Restored'); } }, 'Restore')))));
}

// ---------------- boot ----------------
on('project', () => { if (S.project) shell(); else { unsub(); home(); } });
(async () => {
  await loadSettings();
  applyAppTheme(S.settings);
  onSystemTheme(() => applyAppTheme(S.settings));
  home();
})();
