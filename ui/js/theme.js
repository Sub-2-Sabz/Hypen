// Themes and look: accent palettes, AMOLED black, corner shape, interface font, motion and haptics.
// `palette` and `buildThemeCss` are pure. `applyLook` injects one <style> tag after the base CSS,
// so every colour in the app (all of it reads the CSS variables) changes at once.
import { h, ic, seg, sheet, btn, switchRow, field, select } from './lib.js';
import { S, saveSettings } from './state.js';
import { stack, ensureFont } from './fonts.js';

export const DEFAULT_LOOK = { accent: 'mono', hue: 210, sat: 55, amoled: false, tint: true, radius: 'standard', uiFont: 'System', motion: 'gentle', haptics: false,
  display: 'serif', cut: true, density: 'comfortable', dock: 'float', dockLabels: 'active', contrast: 'normal', bold: false, shelf: 'grid', homeStats: true, homeRecap: true };

export const PRESETS = [
  { id: 'mono', name: 'Ink', note: 'The original black and white', hue: 0, sat: 0 },
  { id: 'ocean', name: 'Ocean', hue: 210, sat: 62 }, { id: 'teal', name: 'Lagoon', hue: 176, sat: 58 },
  { id: 'forest', name: 'Forest', hue: 146, sat: 42 }, { id: 'amber', name: 'Amber', hue: 36, sat: 86 },
  { id: 'rose', name: 'Rose', hue: 340, sat: 62 }, { id: 'crimson', name: 'Crimson', hue: 354, sat: 70 },
  { id: 'violet', name: 'Violet', hue: 264, sat: 56 }, { id: 'slate', name: 'Slate', hue: 218, sat: 20 },
  { id: 'sand', name: 'Sand', hue: 34, sat: 34 },
];
export const RADII = { sharp: [2, 4, 6, 12], standard: [8, 12, 16, 28], soft: [12, 18, 24, 36] };
export const DISPLAY_FONTS = {
  serif: ['Serif', null],
  sans: ['Sans', 'var(--sans)'],
  humanist: ['Humanist', 'Optima, Candara, "Segoe UI", "Noto Sans", sans-serif'],
  rounded: ['Rounded', 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", var(--sans)'],
  slab: ['Slab', 'Rockwell, "Roboto Slab", "Rockwell Nova", "Courier New", Georgia, serif'],
  mono: ['Mono', 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'],
};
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
  const disp = DISPLAY_FONTS[l.display]?.[1];
  if (disp) css += `:root{--display:${disp}}`;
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
  root.dataset.cut = l.cut === false ? 'off' : 'on'; root.dataset.density = l.density; root.dataset.dock = l.dock; root.dataset.labels = l.dockLabels;
  root.dataset.contrast = l.contrast; root.dataset.bold = l.bold ? 'on' : 'off'; root.dataset.shelf = l.shelf;
  root.dataset.stats = l.homeStats === false ? 'off' : 'on'; root.dataset.recapbanner = l.homeRecap === false ? 'off' : 'on';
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

/** hex "#rrggbb" -> { hue, sat } (the two numbers a custom colour is stored as). */
export function hexToHueSat(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  let hu = 0;
  if (d) hu = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: Math.round(((hu * 60) + 360) % 360), sat: Math.round(d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0) };
}
export const hueSatToHex = (hu, sa, l = 45) => {
  const s_ = sa / 100, k = (n) => (n + hu / 30) % 12, a_ = s_ * Math.min(l / 100, 1 - l / 100);
  const f = (n) => Math.round(255 * (l / 100 - a_ * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, '0')).join('');
};

/** The look controls as a panel, for a sheet or the Settings screen. Every change shows at once. */
export function themePanel(onChange = () => {}) {
  const wrap = h('div', { class: 'stack', style: { gap: '20px' } });
  const set = (k, v) => { S.settings.look = { ...lookOf(), [k]: v }; applyLook(); saveSettings(); onChange(); draw(); };
  const swatch = (p, l) => {
    const pl = palette({ ...l, accent: p.id, hue: p.hue, sat: p.sat }, false), pd = palette({ ...l, accent: p.id, hue: p.hue, sat: p.sat }, true);
    const lc = pl || { '--bg': '#fff', '--c': '#ececec', '--primary': '#000' }, dc = pd || { '--bg': '#000', '--c': '#191919', '--primary': '#fff' };
    return h('button', { class: 'theme-card sl', 'aria-pressed': String(l.accent === p.id), 'aria-label': p.name, onClick: () => set('accent', p.id) },
      h('span', { class: 'tc-prev' }, h('i', { style: { background: lc['--bg'] } }, h('b', { style: { background: lc['--primary'] } }), h('u', { style: { background: lc['--c'] } })),
        h('i', { style: { background: dc['--bg'] } }, h('b', { style: { background: dc['--primary'] } }), h('u', { style: { background: dc['--c'] } }))),
      h('span', { class: 'tc-n' }, p.name), l.accent === p.id ? h('span', { class: 'tc-ok' }, ic('check')) : null);
  };
  const group = (title, ...kids) => h('section', { class: 'stack opt-group' }, h('div', { class: 't-label muted' }, title), ...kids);
  const pick = (label, options, key, l) => h('div', { class: 'stack' }, h('div', { class: 't-small' }, label), seg(options, l[key], v => set(key, v)));
  function draw() {
    const l = lookOf(), s = S.settings;
    const live = (patch) => { S.settings.look = { ...lookOf(), accent: 'custom', ...patch }; applyLook(); saveSettings(); onChange(); };
    const hue = h('input', { type: 'range', min: 0, max: 360, value: l.hue, class: 'hue-range', 'aria-label': 'Hue', onInput: (e) => live({ hue: +e.target.value }) });
    const sat = h('input', { type: 'range', min: 5, max: 100, value: l.sat, class: 'sat-range', style: { '--h': l.hue }, 'aria-label': 'Colour strength', onInput: (e) => live({ sat: +e.target.value }) });
    hue.addEventListener('change', draw); sat.addEventListener('change', draw);
    const hex = h('input', { type: 'color', class: 'hex-pick', value: hueSatToHex(l.hue, l.sat), 'aria-label': 'Pick an exact colour',
      onInput: (e) => { const c = hexToHueSat(e.target.value); if (c) live(c); }, onChange: draw });
    wrap.replaceChildren(
      group('Colour',
        seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, v => { s.theme = v; saveSettings(); onChange(); }),
        h('div', { class: 'theme-grid' }, PRESETS.map(p => swatch(p, l))),
        h('div', { class: 'stack card outlined' }, h('div', { class: 't-title-m' }, l.accent === 'custom' ? 'Your own colour' : 'Make your own'),
          h('div', { class: 't-small muted' }, 'Drag to mix a colour, or pick an exact one.'),
          h('label', { class: 'slider-row' }, h('span', {}, 'Hue'), hue), h('label', { class: 'slider-row' }, h('span', {}, 'Strength'), sat),
          h('label', { class: 'slider-row' }, h('span', {}, 'Exact colour'), hex)),
        switchRow('Tint the surfaces', 'Give backgrounds a hint of the colour', l.tint, v => set('tint', v)),
        switchRow('True black in dark mode', 'Saves battery on OLED screens', l.amoled, v => set('amoled', v))),
      group('Shape and type',
        pick('Corners', [['sharp', 'Sharp'], ['standard', 'Standard'], ['soft', 'Soft']], 'radius', l),
        switchRow('Cut corners', 'The pen-cut corner from the logo on cards and buttons', l.cut !== false, v => set('cut', v)),
        field('Headings', h('div', { class: 'row wrap' }, Object.entries(DISPLAY_FONTS).map(([id, [name, st]]) =>
          h('button', { class: 'chip sl fontchip', 'aria-pressed': String(l.display === id), style: st ? { fontFamily: st } : { fontFamily: 'var(--display)' }, onClick: () => set('display', id) }, name)))),
        field('App font', select(UI_FONTS.map(f => [f, f]), l.uiFont, v => set('uiFont', v)))),
      group('Layout',
        pick('Spacing', [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Roomy']], 'density', l),
        pick('Navigation bar', [['float', 'Floating'], ['flat', 'Attached']], 'dock', l),
        pick('Navigation labels', [['active', 'Selected'], ['always', 'Always'], ['never', 'Never']], 'dockLabels', l),
        pick('Shelf', [['grid', 'Covers'], ['list', 'List']], 'shelf', l),
        switchRow('Reading stats on Home', 'Streak, words and book count', l.homeStats !== false, v => set('homeStats', v)),
        switchRow('Recap banner', 'Show the yearly Recap on Home when it is ready', l.homeRecap !== false, v => set('homeRecap', v))),
      group('Motion and touch',
        pick('Animations', [['full', 'Lively'], ['gentle', 'Gentle'], ['reduced', 'Minimal'], ['off', 'Off']], 'motion', l),
        switchRow('Tap feedback', 'A tiny vibration on taps (phones only)', l.haptics, v => { set('haptics', v); if (v) navigator.vibrate?.(12); })),
      group('Readability',
        pick('Contrast', [['normal', 'Standard'], ['high', 'High']], 'contrast', l),
        switchRow('Bolder text', 'Heavier weight for the app’s own text', l.bold, v => set('bold', v))),
      btn('Reset the look', () => { S.settings.look = { ...DEFAULT_LOOK, motionV: 2 }; applyLook(); saveSettings(); onChange(); draw(); }, 'text'));
  }
  draw();
  return wrap;
}

/** The same controls in a sheet. */
export function themeSheet(onChange = () => {}) {
  return sheet({ title: 'Themes and style', cls: 'tall', body: themePanel(onChange), actions: (close) => [btn('Done', close, 'text')] });
}
