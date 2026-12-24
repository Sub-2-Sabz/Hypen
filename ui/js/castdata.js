// Character data helpers. Pure functions (no DOM), so they are reusable and easy to test.
// A character is a story-bible cast entry (name, role, age, eyes, hair, status...) extended with:
//   sheet {look, personality, story, relations, lines, dialogue, tagline}, refs [{id,name,from,image,url,source}],
//   cover (a ref id or an uploaded photo id), chat [], wishes ''

export const LOOK_FIELDS = [['face', 'Face'], ['hair', 'Hair'], ['eyes', 'Eyes'], ['build', 'Build'], ['height', 'Height'], ['skin', 'Skin'], ['style', 'Clothes and style'], ['marks', 'Distinctive marks']];
export const MIND_FIELDS = [['values', 'Values'], ['flaws', 'Flaws'], ['fears', 'Fears'], ['habits', 'Habits'], ['voice', 'How they speak'], ['quirks', 'Quirks']];
export const STORY_FIELDS = [['backstory', 'Backstory'], ['goals', 'Goals'], ['secrets', 'Secrets'], ['arc', 'Arc']];
export const SCORES = [['warmth', 'Warmth'], ['courage', 'Courage'], ['humour', 'Humour'], ['discipline', 'Discipline'], ['curiosity', 'Curiosity']];
export const ROLES = [['protagonist', 'Lead'], ['antagonist', 'Rival'], ['supporting', 'Supporting'], ['minor', 'Minor']];

const str = (v, max = 1200) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const list = (v, n, max = 80) => (Array.isArray(v) ? v.map(x => str(x, max)).filter(Boolean).slice(0, n) : []);

export const emptySheet = () => ({
  tagline: '',
  look: Object.fromEntries(LOOK_FIELDS.map(([k]) => [k, ''])),
  personality: { traits: [], scores: Object.fromEntries(SCORES.map(([k]) => [k, 0])), ...Object.fromEntries(MIND_FIELDS.map(([k]) => [k, ''])) },
  story: Object.fromEntries(STORY_FIELDS.map(([k]) => [k, ''])),
  relations: [], lines: [], dialogue: [],
});

/** Clean whatever the model returned into a sheet of the exact shape the UI expects. */
export function normalizeSheet(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, s = emptySheet();
  s.tagline = str(r.tagline, 140);
  for (const [k] of LOOK_FIELDS) s.look[k] = str(r.look?.[k], 400);
  const p = r.personality || {};
  s.personality.traits = list(p.traits, 8, 40);
  for (const [k] of SCORES) { const n = Number(p.scores?.[k]); s.personality.scores[k] = Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0; }
  for (const [k] of MIND_FIELDS) s.personality[k] = str(p[k], 600);
  for (const [k] of STORY_FIELDS) s.story[k] = str(r.story?.[k], 1200);
  s.relations = (Array.isArray(r.relations) ? r.relations : []).map(x => ({ name: str(x?.name, 60), bond: str(x?.bond, 200) })).filter(x => x.name).slice(0, 12);
  s.lines = list(r.lines, 6, 600); s.dialogue = list(r.dialogue, 6, 300);
  return s;
}

/** Find the first JSON value in a model reply, tolerating code fences and chatter around it. */
export function parseLoose(text, open = '{') {
  const t = String(text || ''), close = open === '{' ? '}' : ']';
  const a = t.indexOf(open), b = t.lastIndexOf(close);
  if (a < 0 || b <= a) throw new Error('The AI reply was not in the expected format. Try again.');
  try { return JSON.parse(t.slice(a, b + 1)); } catch { throw new Error('The AI reply was cut off or malformed. Try again.'); }
}

/** New sheet from the AI wins field by field, but empty AI fields never erase what the writer already has. */
export function mergeSheet(old, fresh) {
  const o = normalizeSheet(old), n = normalizeSheet(fresh), out = emptySheet();
  const pick = (a, b) => (b !== '' && b != null ? b : a);
  out.tagline = pick(o.tagline, n.tagline);
  for (const [k] of LOOK_FIELDS) out.look[k] = pick(o.look[k], n.look[k]);
  out.personality.traits = n.personality.traits.length ? n.personality.traits : o.personality.traits;
  const hasScores = Object.values(n.personality.scores).some(v => v > 0);
  out.personality.scores = hasScores ? n.personality.scores : o.personality.scores;
  for (const [k] of MIND_FIELDS) out.personality[k] = pick(o.personality[k], n.personality[k]);
  for (const [k] of STORY_FIELDS) out.story[k] = pick(o.story[k], n.story[k]);
  out.relations = n.relations.length ? n.relations : o.relations;
  out.lines = n.lines.length ? n.lines : o.lines; out.dialogue = n.dialogue.length ? n.dialogue : o.dialogue;
  return out;
}

const PATHS = new Set(['role', 'age', 'tagline', ...LOOK_FIELDS.map(([k]) => 'look.' + k), 'personality.traits', ...MIND_FIELDS.map(([k]) => 'personality.' + k), ...STORY_FIELDS.map(([k]) => 'story.' + k), 'relations', 'lines', 'dialogue']);

/**
 * Apply a `hypen-sheet` patch ({"look.hair": "...", ...}) from the chat. Unknown paths are ignored.
 * Returns the list of paths that changed, so the UI can say what happened.
 */
export function applySheetPatch(c, patch) {
  const changed = [];
  c.sheet = normalizeSheet(c.sheet);
  for (const [path, value] of Object.entries(patch && typeof patch === 'object' ? patch : {})) {
    if (!PATHS.has(path)) continue;
    if (path === 'role' || path === 'age') { const v = str(value, 40); if (v) { c[path] = v; changed.push(path); } continue; }
    const [a, b] = path.split('.');
    const clean = normalizeSheet(b ? { [a]: { [b]: value } } : { [a]: value });
    const nv = b ? clean[a][b] : clean[a];
    if (nv === '' || (Array.isArray(nv) && !nv.length)) continue;
    if (b) c.sheet[a][b] = nv; else c.sheet[a] = nv;
    changed.push(path);
  }
  return changed;
}

/** How complete a sheet is, 0 to 100. Counts the text fields that have something in them. */
export function completeness(c) {
  const s = normalizeSheet(c.sheet);
  const cells = [...LOOK_FIELDS.map(([k]) => s.look[k]), ...MIND_FIELDS.map(([k]) => s.personality[k]), ...STORY_FIELDS.map(([k]) => s.story[k]), s.tagline, s.personality.traits.length ? 'x' : '', s.lines.length ? 'x' : ''];
  return Math.round(cells.filter(Boolean).length / cells.length * 100);
}

/** One plain-text block describing the character, for the AI and for the "copy everything" button. */
export function sheetText(c) {
  const s = normalizeSheet(c.sheet), out = [`${c.name}${c.role ? ` (${c.role})` : ''}${c.age ? `, age ${c.age}` : ''}`];
  if (s.tagline) out.push(s.tagline);
  const block = (title, rows) => { const l = rows.filter(([, v]) => v && (!Array.isArray(v) || v.length)).map(([k, v]) => `- ${k}: ${Array.isArray(v) ? v.join(', ') : v}`); if (l.length) out.push(title + '\n' + l.join('\n')); };
  block('Looks', LOOK_FIELDS.map(([k, l]) => [l, s.look[k]]));
  block('Personality', [['Traits', s.personality.traits], ...MIND_FIELDS.map(([k, l]) => [l, s.personality[k]])]);
  block('Story', STORY_FIELDS.map(([k, l]) => [l, s.story[k]]));
  if (s.relations.length) out.push('Relationships\n' + s.relations.map(r => `- ${r.name}: ${r.bond}`).join('\n'));
  return out.join('\n\n');
}

const STOP = new Set('The A An And But Or So If Then When While As At In On Of To For From With Without By It Its He She They We You I His Her Their Our Your My Me Him Them Us This That These Those There Here What Who Whom Whose Which Why How Not No Yes Mr Mrs Ms Dr Sir Lady Lord Chapter Prologue Epilogue After Before Because Though Although Still Just Maybe Perhaps Now Once Every Each Some Any All Both One Two Three Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December God Oh Okay Yeah'.split(' '));

/**
 * Offline guess at character names. A word counts as a name when it is capitalised at least `min` times,
 * at least once in the middle of a sentence, and almost never appears in lower case. `known` names are skipped.
 * Returns [{name, count}] most frequent first.
 */
export function detectNames(texts, known = [], min = 3, max = 12) {
  const skip = new Set(known.flatMap(n => String(n).toLowerCase().split(/\s+/)));
  const total = new Map(), mid = new Map(), lower = new Map();
  for (const t of texts) {
    const s = String(t || '');
    for (const m of s.matchAll(/\b([A-Za-z][a-z]{2,})\b/g)) {
      const w = m[1];
      if (w[0] === w[0].toLowerCase()) { lower.set(w, (lower.get(w) || 0) + 1); continue; }
      if (STOP.has(w) || skip.has(w.toLowerCase()) || /ly$/.test(w)) continue;
      total.set(w, (total.get(w) || 0) + 1);
      const before = s.slice(Math.max(0, m.index - 3), m.index).replace(/[ \t]+$/, '');
      if (before && !/[.!?…"“”\n]$/.test(before)) mid.set(w, (mid.get(w) || 0) + 1);
    }
  }
  return [...total].filter(([w, n]) => n >= min && (mid.get(w) || 0) >= 1 && (lower.get(w.toLowerCase()) || 0) / (n + (lower.get(w.toLowerCase()) || 0)) < 0.2)
    .sort((a, b) => b[1] - a[1]).slice(0, max).map(([name, count]) => ({ name, count }));
}

/** A stable hue (0-359) for a name, so every character gets its own colour when they have no photo. */
export const nameHue = (name) => { let h = 7; for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360; return h; };
export const initials = (name) => String(name).trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || '').join('') || '?';
