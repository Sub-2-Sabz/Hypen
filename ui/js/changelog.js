// What's new. The single source for the in-app list; CHANGELOG.md in the repository says the same.
import { h, btn, sheet } from './lib.js';
import { S, saveSettings } from './state.js';
import { VERSION } from './version.js';

export const CHANGELOG = [
  { v: '1.4', date: '2027-01-02', title: 'A reworked writer', groups: [
    ['New', [
      'A reworked writer toolbar: one short row of everyday tools, with the rest sliding out from the arrow at the end.',
      'AI actions in one menu: fix grammar, tighter, more vivid, add senses, show don’t tell, expand, shorten, polish dialogue, tone changes, describe it, or your own instruction. With nothing selected they work on the paragraph you are in.',
      'Ask about a selection: send a passage to the chat with one tap.',
      'Scenes: see a chapter as scenes with word counts, jump to one, and move it up or down. Scene breaks have their own button.',
      'Writing insights: reading ease, sentence rhythm, words and phrases you lean on, -ly adverbs and filter words, with plain tips. Tap a word to find it.',
      'Snippets: type ;sb, ;em or your own code and a space, and it expands in place.']],
    ['Autocorrect', [
      'About 950 built-in typo fixes, up from about 600.',
      'It learns from you: undo a correction and that word is left alone; pick the same fix twice and it starts making it for you. See and edit both in Settings → Writing.',
      'Agreement and homophones: he don’t → he doesn’t, they was → they were, there own → their own, and more.',
      'Fiction punctuation: “Go.” she said becomes “Go,” she said.']],
    ['Fixed', [
      'A space before ; is no longer removed while you type, so snippet codes work.',
      'The toolbar fits a phone’s width without scrolling.']]] },
  { v: '1.3', date: '2026-12-29', title: 'Calmer, customizable, and connected', groups: [
    ['New', [
      'Co-write without a server: invite a friend with a short code, no accounts and nothing to host.',
      'Tools are now floating buttons at the bottom of Home instead of a crowded grid.',
      'A redesigned Settings with sections and search.',
      'Back up everything to one file, and restore it on any device.',
      'This What’s new page, shown once after each update.']],
    ['Customize', [
      'Pick any exact colour for your theme.',
      'Heading fonts, cut corners on or off, three spacing levels, and a floating or attached navigation bar with labels you choose.',
      'Shelf as covers or a list, plus switches for the Home stats and the Recap banner.',
      'High contrast and bolder text for easier reading.',
      'Focus mode and typewriter scrolling while you write, and a daily word goal in Settings.']],
    ['Improved', [
      'Animations are gentler by default. Lively brings the old ones back; Minimal and Off are there too.',
      'The update check works when GitHub limits requests or a token is wrong, and it tells you what to do.']]] },
  { v: '1.2', date: '2026-12-28', title: 'Recap and a new look', groups: [
    ['New', ['Recap, a swipeable story of your writing year, from 15 December to 31 January.', 'An editorial redesign with a floating navigation bar, a cover-story Home and a table-of-contents chapter list.']],
    ['Improved', ['The keyboard no longer covers the chat box on Android.', 'About 120 more autocorrect fixes, plus real-word mix-ups like “should of” and “its a”.', 'The AI matches your voice, remembers facts per chapter, and only flags plot holes it can quote.']]] },
  { v: '1.0', title: 'Whole-book AI and updates', groups: [
    ['New', ['The AI reads every chapter, not just the open one.', 'The Cast tab for characters, with lookalike search and reference photos.', 'Automatic GitHub releases and in-app updates.']]] },
  { v: '0.5', title: 'Characters and smarter text', groups: [
    ['New', ['Character Visualizer with chat, mood board and lookalike suggestions.', 'Stronger offline autocorrect.', 'First-person italic thoughts are understood in third-person books.']]] },
  { v: '0.1', title: 'First release', groups: [
    ['New', ['Rich text editor with live autocorrect and auto format.', 'AI suggestions, story checks and a project planner.', 'Export to DOCX, PDF, EPUB and more, and a Royal Road helper.']]] },
];

const cmp = (a, b) => { const p = (x) => String(x).split('.').map(n => parseInt(n, 10) || 0); const [A, B] = [p(a), p(b)]; for (let i = 0; i < 3; i++) if ((A[i] || 0) !== (B[i] || 0)) return (A[i] || 0) - (B[i] || 0); return 0; };
/** Entries newer than `seen`, newest first. With no `seen`, just the latest. */
export const entriesSince = (seen, list = CHANGELOG) => seen ? list.filter(e => cmp(e.v, seen) > 0) : list.slice(0, 1);
/** The entry to show for the running version ("1.2.0" matches "1.2"). */
export const forVersion = (ver, list = CHANGELOG) => { const m = String(ver).split('.').slice(0, 2).join('.'); return list.find(e => e.v === m) || list[0]; };

const entryEl = (e, open) => h('section', { class: 'cl-entry' },
  h('div', { class: 'cl-head' }, h('b', { class: 'cl-v' }, `Version ${e.v}`), e.date && h('span', { class: 't-small muted' }, new Date(e.date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))),
  h('div', { class: 'cl-title' }, e.title),
  ...e.groups.map(([g, items]) => h('div', { class: 'cl-group' }, h('div', { class: 't-label muted' }, g), h('ul', {}, items.map(t => h('li', {}, t))))));

export function whatsNewSheet({ all = true } = {}) {
  const cur = forVersion(VERSION);
  const rest = CHANGELOG.filter(e => e !== cur);
  const body = h('div', { class: 'stack cl' }, entryEl(cur),
    all && rest.length ? h('details', { class: 'cl-older' }, h('summary', {}, 'Earlier versions'), ...rest.map(e => entryEl(e))) : null);
  return sheet({ title: 'What’s new', cls: 'tall', body, actions: (close) => [btn('Got it', close)] });
}

/** After an update, show the list once. A first install shows nothing. */
export function startWhatsNew() {
  const mm = String(VERSION).split('.').slice(0, 2).join('.');   // builds of the same release do not re-open it
  const seen = S.settings.seenVersion;
  if (!seen) { S.settings.seenVersion = mm; saveSettings(); return; }
  if (seen === mm) return;
  setTimeout(() => {
    if (navigator.webdriver || document.querySelector('#layer .sheet, .recap')) return;
    S.settings.seenVersion = mm; saveSettings();
    whatsNewSheet();
  }, 2600);
}
