// Fonts: system fonts, free Google Fonts (loaded on first use, then cached by the browser),
// and font files the person adds themselves.
import { kvAll, kvSet, kvDel } from './store.js';

/** [name, group, css2 axis spec or '' for a plain request] */
const G = (n, group, q) => ({ name: n, group, q, google: true });
export const FONTS = [
  { name: 'Book serif', group: 'System', css: 'var(--serif)', system: true },
  { name: 'Georgia', group: 'System', system: true }, { name: 'Palatino', group: 'System', system: true },
  { name: 'Times New Roman', group: 'System', system: true }, { name: 'System sans', group: 'System', css: 'var(--sans)', system: true },
  { name: 'Arial', group: 'System', system: true }, { name: 'Verdana', group: 'System', system: true }, { name: 'Courier New', group: 'System', system: true },
  G('Lora', 'Serif', 'ital,wght@0,400..700;1,400..700'), G('Merriweather', 'Serif', 'ital,wght@0,300..900;1,300..900'),
  G('EB Garamond', 'Serif', 'ital,wght@0,400..800;1,400..800'), G('Crimson Pro', 'Serif', 'ital,wght@0,200..900;1,200..900'),
  G('Libre Baskerville', 'Serif', 'ital,wght@0,400..700;1,400..700'), G('Source Serif 4', 'Serif', 'ital,wght@0,200..900;1,200..900'),
  G('Literata', 'Serif', 'ital,wght@0,200..900;1,200..900'), G('Spectral', 'Serif', 'ital,wght@0,400;0,700;1,400;1,700'),
  G('Cormorant Garamond', 'Serif', 'ital,wght@0,300..700;1,300..700'), G('Playfair Display', 'Serif', 'ital,wght@0,400..900;1,400..900'),
  G('PT Serif', 'Serif', 'ital,wght@0,400;0,700;1,400;1,700'), G('Noto Serif', 'Serif', 'ital,wght@0,100..900;1,100..900'),
  G('Vollkorn', 'Serif', 'ital,wght@0,400..900;1,400..900'), G('Alegreya', 'Serif', 'ital,wght@0,400..900;1,400..900'),
  G('Bitter', 'Serif', 'ital,wght@0,100..900;1,100..900'),
  G('Inter', 'Sans', 'wght@400..700'), G('Open Sans', 'Sans', 'ital,wght@0,300..800;1,300..800'), G('Nunito', 'Sans', 'ital,wght@0,200..1000;1,200..1000'),
  G('Source Sans 3', 'Sans', 'ital,wght@0,200..900;1,200..900'), G('Work Sans', 'Sans', 'ital,wght@0,100..900;1,100..900'),
  G('Atkinson Hyperlegible', 'Easy to read', 'ital,wght@0,400;0,700;1,400;1,700'), G('Lexend', 'Easy to read', 'wght@100..900'),
  G('Courier Prime', 'Typewriter', 'ital,wght@0,400;0,700;1,400;1,700'), G('IBM Plex Mono', 'Typewriter', 'ital,wght@0,400;0,700;1,400;1,700'), G('Special Elite', 'Typewriter', ''),
  G('Caveat', 'Handwriting', 'wght@400..700'),
];
const GENERIC = { Serif: 'serif', Sans: 'sans-serif', 'Easy to read': 'sans-serif', Typewriter: 'monospace', Handwriting: 'cursive', System: 'serif' };

const custom = new Map(); // name → {name}
const loaded = new Set();

export const customFonts = () => [...custom.keys()];
export const allFonts = () => [...FONTS, ...customFonts().map(name => ({ name, group: 'Yours', custom: true }))];

/** CSS font-family value for a font name. */
export function stack(name) {
  if (!name) return 'var(--serif)';
  const f = FONTS.find(x => x.name === name);
  if (f?.css) return f.css;
  if (f?.system) return `"${name}", ${GENERIC.System}`;
  if (f) return `"${name}", ${GENERIC[f.group] || 'serif'}`;
  return `"${name}", serif`;
}

function addLink(href) {
  return new Promise((resolve, reject) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href;
    l.onload = () => resolve(); l.onerror = () => { l.remove(); reject(new Error('offline')); };
    document.head.append(l);
  });
}

/** Make sure a font is available. Never throws: text just falls back until it arrives. */
export async function ensureFont(name) {
  const f = FONTS.find(x => x.name === name);
  if (!f?.google || loaded.has(name)) return true;
  const fam = encodeURIComponent(name).replace(/%20/g, '+');
  try {
    try { await addLink(`https://fonts.googleapis.com/css2?family=${fam}${f.q ? ':' + f.q : ''}&display=swap`); }
    catch { await addLink(`https://fonts.googleapis.com/css2?family=${fam}&display=swap`); }
    await Promise.race([document.fonts.load(`16px "${name}"`), new Promise(r => setTimeout(r, 6000))]);
    loaded.add(name);
    return true;
  } catch { return false; }
}

/** Register fonts the person added, once at startup. */
export async function loadCustomFonts() {
  for (const rec of await kvAll('font:')) {
    try {
      const face = new FontFace(rec.name, rec.data);
      await face.load();
      document.fonts.add(face);
      custom.set(rec.name, true);
    } catch { /* a damaged font file is skipped */ }
  }
}

/** Add a .ttf/.otf/.woff/.woff2 file. Returns the family name. */
export async function addCustomFont(file) {
  const data = await file.arrayBuffer();
  const name = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+(regular|italic|bold)$/i, '').trim().slice(0, 40) || 'My font';
  const face = new FontFace(name, data);
  await face.load(); // throws when the file is not a font
  document.fonts.add(face);
  custom.set(name, true);
  await kvSet('font:' + name, { name, data });
  return name;
}
export async function removeCustomFont(name) { custom.delete(name); await kvDel('font:' + name); }

export const isGoogle = (name) => !!FONTS.find(f => f.name === name)?.google;
