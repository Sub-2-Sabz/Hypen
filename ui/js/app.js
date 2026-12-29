// App shell: theme, navigation, and wiring of the views.
import { startWhatsNew } from './changelog.js';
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
import { brainstormView } from './brainstorm.js';
import { wordsView } from './words.js';
import { statsView } from './stats.js';
import { castView } from './characters.js';
import { startUpdateChecks } from './updater.js';
import { startRecapPrompt, openRecap } from './recap.js';
import { applyLook, initHaptics } from './theme.js';
import { initMotion, setDirection, initDock } from './motion.js';
import { popBack } from './back.js';
import { loadCustomFonts, ensureFont, isGoogle } from './fonts.js';

const GLOBAL = new Set(['library', 'settings', 'brainstorm', 'words', 'stats']);
const NAV = [['write', 'Write', 'write'], ['plan', 'Plan', 'plan'], ['cast', 'Cast', 'users'], ['assistant', 'Assistant', 'ai'], ['publish', 'Publish', 'publish']];
const app = document.getElementById('app');
let views = {}, builtFor = undefined, prev = 'library', globals = null;

export function go(view) {
  if (view === 'settings' || view === 'brainstorm' || view === 'words' || view === 'stats') prev = GLOBAL.has(S.view) && S.view !== 'library' ? prev : S.view;
  if (S.view === 'write' && views.write) views.write.flush();
  setDirection(S.view, view);
  S.view = view;
  render();
}
const backTarget = () => (prev && prev !== 'settings' && prev !== S.view ? prev : 'library');
const openChapter = (id) => { views.write.load(id); go('write'); };

function applyTheme() {
  const s = S.settings;
  applyLook(s.look);
  document.documentElement.dataset.typewriter = s.typewriter ? 'on' : '';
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
  globals ||= { library: libraryView(go), settings: settingsView(() => go(prev === 'settings' ? 'library' : prev)), brainstorm: brainstormView(() => go(backTarget())), words: wordsView(() => go(backTarget())), stats: statsView(() => go(backTarget())) };
  views = { ...globals };
  if (S.book) {
    views.write = createWrite(go);
    views.plan = planView(go, openChapter);
    views.cast = castView(go, { flush: () => views.write?.flush(), reload: () => views.write?.load(S.chapterId) });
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
  const inBook = !!S.book && !GLOBAL.has(view);
  const navBtn = ([v, label, ico]) => h('button', { 'aria-current': S.view === v ? 'page' : null, onClick: () => go(v), disabled: !S.book && !GLOBAL.has(v) }, h('span', { class: 'pill', html: icon(ico) }), h('span', { class: 'lbl' }, label));
  const railItems = [['library', 'Library', 'library'], ['brainstorm', 'Brainstorm', 'brain'], ['words', 'Words', 'dict'], ['stats', 'Stats', 'stats'], ...(S.book ? NAV : []), ['settings', 'Settings', 'settings']];
  const rail = h('nav', { class: 'rail', 'aria-label': 'Main' }, h('img', { class: 'logo', src: 'logo.svg', alt: 'HyPen' }), railItems.map(navBtn));
  const main = h('main', { class: 'main' }, views[view].el, inBook ? h('nav', { class: 'nav', 'aria-label': 'Sections' }, NAV.map(navBtn)) : null);
  app.replaceChildren(h('div', { class: 'shell' }, rail, main));
  views[view].show();
  initDock(app.querySelector('.nav'));
  if (view === 'write') requestAnimationFrame(() => views.write.editor.scanNow());
}

// Keep the layout above the on-screen keyboard. Three signals, whichever the platform provides:
// the window shrinks (nothing to do), the visual viewport shrinks, or Android tells us the keyboard height.
const vv = window.visualViewport;
let maxInner = innerHeight;
const fit = () => {
  const base = vv ? vv.height : innerHeight;
  maxInner = Math.max(maxInner, innerHeight);
  const windowShrunk = maxInner - innerHeight > 80, native = window.__nativeKb || 0;
  const vh = native && !windowShrunk && innerHeight - base < 40 ? Math.min(base, innerHeight - native) : base;
  document.documentElement.style.setProperty('--vh', Math.round(vh) + 'px');
};
window.__setNativeKb = (px) => { window.__nativeKb = +px || 0; fit(); };
vv?.addEventListener('resize', fit); addEventListener('resize', fit); fit();

// Back button / swipe: close the top-most layer, else step back one screen, else let the app exit.
function navBack() {
  if (popBack()) return true;
  const pop = document.querySelector('.pop');
  if (pop) { pop.remove(); return true; }
  const v = S.view;
  if (v === 'library') return false;
  if (GLOBAL.has(v)) { go(backTarget()); return true; }
  if (v === 'write') { if (views.write?.back?.()) return true; go('library'); return true; }
  go('write');
  return true;
}
window.__hypenBack = navBack;
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
on('settings', applyTheme);

(async function start() {
  await loadAll();
  loadCustomFonts().then(() => document.fonts.ready).catch(() => {});
  if (isGoogle(S.settings.font)) ensureFont(S.settings.font);
  initHaptics(); initMotion();
  applyTheme();
  S.view = 'library';
  render();
  if (S.books.length === 1 && new URLSearchParams(location.search).has('open')) { openBook(S.books[0].id); go('write'); }
  window.__hypen = { S, go, openBook, openRecap, get views() { return views; } };
  if (S.book) localContinuity();
  startUpdateChecks(); startRecapPrompt(); startWhatsNew();
})();
