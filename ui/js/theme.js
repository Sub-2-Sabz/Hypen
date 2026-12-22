// Themes and look: accent palettes, AMOLED black, corner shape, interface font, motion and haptics.
// `palette` and `buildThemeCss` are pure. `applyLook` injects one <style> tag after the base CSS,
// so every colour in the app (all of it reads the CSS variables) changes at once.
import { h, ic, seg, sheet, btn, switchRow, field, select } from './lib.js';
import { S, saveSettings } from './state.js';
import { stack, ensureFont } from './fonts.js';

export const DEFAULT_LOOK = { accent: 'mono', hue: 210, sat: 55, amoled: false, tint: true, radius: 'standard', uiFont: 'System', motion: 'full', haptics: false };

export const PRESETS = [
  { id: 'mono', name: 'Ink', note: 'The original black and white', hue: 0, sat: 0 },
  { id: 'ocean', name: 'Ocean', hue: 210, sat: 62 }, { id: 'teal', name: 'Lagoon', hue: 176, sat: 58 },
  { id: 'forest', name: 'Forest', hue: 146, sat: 42 }, { id: 'amber', name: 'Amber', hue: 36, sat: 86 },
  { id: 'rose', name: 'Rose', hue: 340, sat: 62 }, { id: 'crimson', name: 'Crimson', hue: 354, sat: 70 },
  { id: 'violet', name: 'Violet', hue: 264, sat: 56 }, { id: 'slate', name: 'Slate', hue: 218, sat: 20 },
  { id: 'sand', name: 'Sand', hue: 34, sat: 34 },
];
export const RADII = { sharp: [2, 4, 6, 12], standard: [8, 12, 16, 28], soft: [12, 18, 24, 36] };
export const UI_FONTS = ['System', 'Inter', 'Nunito', 'Open Sans', 'Source Sans 3', 'Work Sans', 'Atkinson Hyperlegible', 'Lexend'];

export const lookOf = (s = S.settings) => ({ ...DEFAULT_LOOK, ...(s.look || {}) });
const clamp = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(+n) ? +n : a));
const hsl = (h_, s, l) => `hsl(${Math.round(h_)} ${Math.round(s)}% ${l}%)`;

/** Colour variables for one accent. Returns null for plain monochrome so the base CSS stays in charge. */
export function palette(look, dark) {
  const p = look.accent === 'custom' ? { hue: look.hue, sat: look.sat } : PRESETS.find(x => x.id === look.accent);
  const amoled = dark && look.amoled;
  if (!p || look.accent === 'mono') return amoled ? { '--bg': '#000', '--surface': '#000', '--c-low': '#0c0c0c', '--desk': '#000' } : null;
  const hu = clamp(p.hue, 0, 360), sa = clamp(p.sat, 0, 100), t = look.tint ? 1 : 0;
  if (!dark) return {
    '--bg': hsl(hu, 30 * t * sa / 60, 99), '--surface': hsl(hu, 30 * t * sa / 60, 97.5), '--c-low': hsl(hu, 28 * t * sa / 60, 95.5), '--c': hsl(hu, 26 * t * sa / 60, 93.5),
    '--c-high': hsl(hu, 24 * t * sa / 60, 91), '--c-highest': hsl(hu, 22 * t * sa / 60, 88),
    '--on': hsl(hu, 24 * t, 8), '--on-var': hsl(hu, 10 * t, 36), '--outline': hsl(hu, 8 * t, 52), '--outline-var': hsl(hu, 14 * t, 82),
    '--primary': hsl(hu, sa, 30), '--on-primary': '#fff', '--primary-c': hsl(hu, sa * .8, 90), '--on-primary-c': hsl(hu, sa, 14),
  };
  return {
    '--bg': amoled ? '#000' : hsl(hu, 16 * t, 6), '--surface': amoled ? '#050505' : hsl(hu, 16 * t, 8), '--c-low': hsl(hu, 15 * t, amoled ? 6 : 10), '--c': hsl(hu, 14 * t, amoled ? 9 : 13),
    '--c-high': hsl(hu, 13 * t, amoled ? 12 : 17), '--c-highest': hsl(hu, 12 * t, amoled ? 16 : 21), '--desk': amoled ? '#000' : hsl(hu, 16 * t, 5),
    '--on': hsl(hu, 12 * t, 94), '--on-var': hsl(hu, 8 * t, 68), '--outline': hsl(hu, 6 * t, 45), '--outline-var': hsl(hu, 8 * t, 22),
    '--primary': hsl(hu, Math.min(sa, 75), 78), '--on-primary': hsl(hu, sa, 12), '--primary-c': hsl(hu, sa * .5, 22), '--on-primary-c': hsl(hu, 40, 92),
  };
}

const decl = (o) => Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';');
export function buildThemeCss(look) {
  const l = { ...DEFAULT_LOOK, ...look };
  let css = '';
  const light = palette(l, false), dark = palette(l, true);
  if (light) css += `:root{${decl(light)}}`;
  if (dark) css += `:root[data-theme="dark"]{${decl(dark)}}`;
  const r = RADII[l.radius] || RADII.standard;
  if (l.radius !== 'standard') css += `:root{--r-s:${r[0]}px;--r-m:${r[1]}px;--r-l:${r[2]}px;--r-xl:${r[3]}px}`;
  if (l.uiFont && l.uiFont !== 'System') css += `:root{--sans:${stack(l.uiFont)},system-ui,sans-serif}`;
  return css;
}

let tag;
/** Inject the theme. Safe to call often. */
export function applyLook(look = lookOf()) {
  const l = { ...DEFAULT_LOOK, ...look };
  if (!tag) { tag = document.createElement('style'); tag.id = 'hy-theme'; document.head.append(tag); }
  const css = buildThemeCss(l);
  if (tag.textContent !== css) tag.textContent = css;
  const root = document.documentElement;
  root.dataset.motion = l.motion; root.dataset.haptics = l.haptics ? 'on' : 'off'; root.dataset.accent = l.accent;
  if (l.uiFont !== 'System') ensureFont(l.uiFont);
}

/** A short tick on taps, when the device supports it and the person turned it on. */
export function initHaptics() {
  document.addEventListener('pointerdown', (e) => {
    if (document.documentElement.dataset.haptics !== 'on' || !navigator.vibrate) return;
    if (e.target.closest?.('button, .sl, [role=button]')) navigator.vibrate(6);
  }, { passive: true });
}

export const themeName = (l = lookOf()) => l.accent === 'custom' ? 'Custom' : (PRESETS.find(p => p.id === l.accent)?.name || 'Ink');

/** The picker sheet. Every change shows at once; the sheet itself is the preview. */
export function themeSheet(onChange = () => {}) {
  const wrap = h('div', { class: 'stack', style: { gap: '18px' } });
  const set = (k, v) => { S.settings.look = { ...lookOf(), [k]: v }; applyLook(); saveSettings(); onChange(); draw(); };
  const swatch = (p, l) => {
    const pl = palette({ ...l, accent: p.id, hue: p.hue, sat: p.sat }, false), pd = palette({ ...l, accent: p.id, hue: p.hue, sat: p.sat }, true);
    const lc = pl || { '--bg': '#fff', '--c': '#ececec', '--primary': '#000' }, dc = pd || { '--bg': '#000', '--c': '#191919', '--primary': '#fff' };
    return h('button', { class: 'theme-card sl', 'aria-pressed': String(l.accent === p.id), 'aria-label': p.name, onClick: () => set('accent', p.id) },
      h('span', { class: 'tc-prev' }, h('i', { style: { background: lc['--bg'] } }, h('b', { style: { background: lc['--primary'] } }), h('u', { style: { background: lc['--c'] } })),
        h('i', { style: { background: dc['--bg'] } }, h('b', { style: { background: dc['--primary'] } }), h('u', { style: { background: dc['--c'] } }))),
      h('span', { class: 'tc-n' }, p.name), l.accent === p.id ? h('span', { class: 'tc-ok' }, ic('check')) : null);
  };
  function draw() {
    const l = lookOf(), s = S.settings;
    const hue = h('input', { type: 'range', min: 0, max: 360, value: l.hue, class: 'hue-range', 'aria-label': 'Hue', onInput: (e) => { S.settings.look = { ...lookOf(), accent: 'custom', hue: +e.target.value }; applyLook(); saveSettings(); onChange(); } });
    const sat = h('input', { type: 'range', min: 5, max: 100, value: l.sat, class: 'sat-range', style: { '--h': l.hue }, 'aria-label': 'Colour strength', onInput: (e) => { S.settings.look = { ...lookOf(), accent: 'custom', sat: +e.target.value }; applyLook(); saveSettings(); onChange(); } });
    hue.addEventListener('change', draw); sat.addEventListener('change', draw);
    wrap.replaceChildren(
      h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Mode'), seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, v => { s.theme = v; saveSettings(); onChange(); })),
      h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Colour'), h('div', { class: 'theme-grid' }, PRESETS.map(p => swatch(p, l)))),
      h('div', { class: 'stack card outlined' }, h('div', { class: 't-title-m' }, l.accent === 'custom' ? 'Your own colour' : 'Make your own'),
        h('div', { class: 't-small muted' }, 'Drag to mix a colour. It becomes your theme.'), h('label', { class: 'slider-row' }, h('span', {}, 'Hue'), hue), h('label', { class: 'slider-row' }, h('span', {}, 'Strength'), sat)),
      switchRow('Tint the surfaces', 'Give backgrounds a hint of the colour', l.tint, v => set('tint', v)),
      switchRow('True black in dark mode', 'Saves battery on OLED screens', l.amoled, v => set('amoled', v)),
      h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Corners'), seg([['sharp', 'Sharp'], ['standard', 'Standard'], ['soft', 'Soft']], l.radius, v => set('radius', v))),
      field('App font', select(UI_FONTS.map(f => [f, f]), l.uiFont, v => set('uiFont', v))),
      h('div', { class: 'stack' }, h('div', { class: 't-label muted' }, 'Animations'), seg([['full', 'Full'], ['reduced', 'Calm'], ['off', 'Off']], l.motion, v => set('motion', v))),
      switchRow('Tap feedback', 'A tiny vibration on taps (phones only)', l.haptics, v => { set('haptics', v); if (v) navigator.vibrate?.(12); }),
      btn('Reset to Ink', () => { S.settings.look = { ...DEFAULT_LOOK }; applyLook(); saveSettings(); onChange(); draw(); }, 'text'));
  }
  draw();
  return sheet({ title: 'Themes and style', cls: 'tall', body: wrap, actions: (close) => [btn('Done', close, 'text')] });
}
