// "What to write next": settings, timing and back-off in one reusable place.
// The settings page and the editor's tune sheet both build their controls from `suggestPanel`.
import { h, seg, select, field, switchRow, sheet, btn } from './lib.js';
import { S, saveSettings } from './state.js';

export const MODES = [['auto', 'Automatic'], ['manual', 'When I ask'], ['off', 'Off']];
export const LENGTHS = [['short', 'A phrase'], ['medium', 'A sentence'], ['long', 'A few lines']];
export const DELAYS = [['1000', '1 second'], ['1500', '1.5 seconds'], ['2500', '2.5 seconds'], ['4000', '4 seconds']];

/** Works with settings saved before this option existed. */
export const suggestMode = (a = S.settings.ai) => a.suggest || (a.ghost === false ? 'off' : 'auto');
export const ghostLength = (a = S.settings.ai) => a.ghostLen || 'short';

/** How long to wait after a pause. Each dismissal in a row adds a little, up to three times the base. */
export function delayFor(a = S.settings.ai, dismissals = 0) {
  const base = +a.delay || 1500;
  return a.backoff === false ? base : Math.round(base * Math.min(3, 1 + 0.7 * dismissals));
}

/** Split off the first word of a suggestion so it can be taken one word at a time. */
export function firstWord(text) {
  const m = /^\s*[^\s]+(?:\s|$)?/.exec(text || '');
  const word = m ? m[0] : '';
  return { word, rest: (text || '').slice(word.length) };
}

/** After a dismissal, stay quiet until the chapter has grown by this many words. */
export const QUIET_WORDS = 8;

/** Controls for every suggestion option. `onChange` runs after each change so callers can redraw. */
export function suggestPanel(onChange = () => {}) {
  const a = S.settings.ai;
  const set = (k, v) => { a[k] = v; if (k === 'suggest') a.ghost = v !== 'off'; saveSettings(); onChange(k, v); };
  return h('div', { class: 'stack', style: { gap: '14px' } },
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Suggest the next words'), seg(MODES, suggestMode(a), v => set('suggest', v)),
      h('p', { class: 't-small muted' }, 'Automatic shows grey text after you pause. "When I ask" waits for the Continue button. Idea chips only appear when you tap Ideas.')),
    h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'How much at a time'), seg(LENGTHS, ghostLength(a), v => set('ghostLen', v))),
    field('Wait after I pause for', select(DELAYS, String(a.delay || 1500), v => set('delay', +v))),
    switchRow('Back off when I dismiss', 'Wait longer after each dismissed suggestion, and stay quiet until you have written more', a.backoff !== false, v => set('backoff', v)));
}

/** The same controls in a sheet, opened from the editor. */
export function suggestSheet(onChange) {
  const s = sheet({ title: 'Suggestions', body: suggestPanel(onChange), actions: (close) => [btn('Done', close, 'text')] });
  return s;
}
