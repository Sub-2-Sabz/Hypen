// App shell: theme, navigation, and wiring of the views.
import { h, icon, toast } from './lib.js';
import { S, on, loadAll, openBook } from './state.js';
import { libraryView } from './library.js';
import { createWrite } from './write.js';
import { planView } from './plan.js';
import { assistantView } from './assistant.js';
import { publishView } from './publish.js';
import { settingsView } from './settings.js';
import { localContinuity } from './ai.js';
import { setSystemBars } from './bridge.js';
import { loadCustomFonts, ensureFont, isGoogle } from './fonts.js';

const NAV = [['write', 'Write', 'write'], ['plan', 'Plan', 'plan'], ['assistant', 'Assistant', 'ai'], ['publish', 'Publish', 'publish']];
const app = document.getElementById('app');
let views = {}, builtFor = undefined, prev = 'library';

export function go(view) {
  if (view === 'settings') prev = S.view === 'settings' ? prev : S.view;
  if (S.view === 'write' && views.write) views.write.flush();
  S.view = view;
  render();
}
const openChapter = (id) => { views.write.load(id); go('write'); };

function applyTheme() {
  const s = S.settings;
  const dark = s.theme === 'dark' || (s.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.paper = s.paper === 'white' ? 'white' : '';
  const bg = getComputedStyle(document.body).backgroundColor.match(/\d+/g) || [];
  const hex = '#' + bg.slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('');
  document.querySelector('meta[name=theme-color]').content = hex.length === 7 ? hex : (dark ? '#000000' : '#ffffff');
  setSystemBars(hex.length === 7 ? hex : (dark ? '#000000' : '#ffffff'), !dark);
}

function build() {
  const reload = () => { go('library'); };
  views = { library: libraryView(go), settings: settingsView(() => go(prev === 'settings' ? 'library' : prev)) };
  if (S.book) {
    views.write = createWrite(go);
    views.plan = planView(go, openChapter);
    views.assistant = assistantView(go, openChapter);
    views.publish = publishView(go, () => views.write.flush(), reload);
    views.write.load(S.chapterId);
  }
  builtFor = S.book?.id || null;
}

function render() {
  applyTheme();
  if ((S.book?.id || null) !== builtFor) build();
  const view = views[S.view] ? S.view : 'library';
  const inBook = !!S.book && view !== 'library' && view !== 'settings';
  const navBtn = ([v, label, ico]) => h('button', { 'aria-current': S.view === v ? 'page' : null, onClick: () => go(v), disabled: !S.book && v !== 'library' }, h('span', { class: 'pill', html: icon(ico) }), label);
  const railItems = [['library', 'Library', 'library'], ...(S.book ? NAV : []), ['settings', 'Settings', 'settings']];
  const rail = h('nav', { class: 'rail', 'aria-label': 'Main' }, h('img', { class: 'logo', src: 'logo.svg', alt: 'HyPen' }), railItems.map(navBtn));
  const main = h('main', { class: 'main' }, views[view].el, inBook ? h('nav', { class: 'nav', 'aria-label': 'Sections' }, NAV.map(navBtn)) : null);
  app.replaceChildren(h('div', { class: 'shell' }, rail, main));
  views[view].show();
  if (view === 'write') requestAnimationFrame(() => views.write.editor.scanNow());
}

// keep layout above the on-screen keyboard
const vv = window.visualViewport;
const fit = () => document.documentElement.style.setProperty('--vh', (vv ? vv.height : innerHeight) + 'px');
vv?.addEventListener('resize', fit); addEventListener('resize', fit); fit();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
on('settings', applyTheme);

(async function start() {
  await loadAll();
  loadCustomFonts().then(() => document.fonts.ready).catch(() => {});
  if (isGoogle(S.settings.font)) ensureFont(S.settings.font);
  applyTheme();
  S.view = 'library';
  render();
  if (S.books.length === 1 && new URLSearchParams(location.search).has('open')) { openBook(S.books[0].id); go('write'); }
  window.__hypen = { S, go, openBook, get views() { return views; } };
  if (S.book) localContinuity();
})();
