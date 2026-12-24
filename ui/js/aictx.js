// What the AI is told about the writer, the book's style and the library. Kept in one place so every AI call agrees.
import { core } from './bridge.js';
import { S, bookWords } from './state.js';
import { buildMap } from './editor.js';
import { italicRanges, markItalics } from './thoughts.js';

export const TONES = [['balanced', 'Balanced'], ['encouraging', 'Encouraging'], ['direct', 'Direct and blunt'], ['playful', 'Playful']];
export const LENGTHS = [['brief', 'Brief'], ['normal', 'Normal'], ['detailed', 'Detailed']];
export const INITIATIVE = [['ask', 'Ask before assuming'], ['balanced', 'Balanced'], ['proactive', 'Take initiative']];
export const EDIT_MODES = [['off', 'Off'], ['ask', 'Ask me first'], ['auto', 'Allow directly']];

const TONE_TXT = { encouraging: 'Be warm and encouraging, but still honest about problems.', direct: 'Be direct and blunt. Skip praise; lead with the problem.', playful: 'Be lightly playful and witty.', balanced: '' };
const LEN_TXT = { brief: 'Keep replies very short.', detailed: 'Give thorough, detailed answers when the question deserves it.', normal: '' };
const INIT_TXT = { ask: 'If a request is ambiguous or you lack a fact, ask one short question instead of assuming.', proactive: 'Take initiative and offer next steps, flagging assumptions clearly.', balanced: 'Make reasonable choices but state any assumption in one short line.' };

/** The writer's personalisation as a short block of facts and instructions. */
export function personaText() {
  const p = S.settings.persona || {};
  const l = [];
  if (p.name) l.push(`The writer's name is ${p.name}; use it sparingly.`);
  if (p.about) l.push(`About them: ${p.about}`);
  for (const t of [TONE_TXT[p.tone], LEN_TXT[p.length], INIT_TXT[p.initiative]]) if (t) l.push(t);
  if (p.dialect === 'us') l.push('Use US spelling in anything you write.'); else if (p.dialect === 'uk') l.push('Use UK spelling in anything you write.');
  if (p.rating === 'clean') l.push('Keep any text you write family friendly: no profanity or explicit content.');
  else if (p.rating === 'mature') l.push('This is mature fiction: profanity and dark themes are fine when the story calls for them.');
  if (p.notes) l.push(`Their standing instructions: ${p.notes}`);
  return l.join('\n');
}

const MARKED = new WeakMap();
/** A chapter's text with *asterisks* around italic runs (direct thoughts), for anything sent to the AI. Cached per chapter version. */
export function chapterMarked(c) {
  if (!c) return '';
  if (!c.html) return c.text || '';
  const hit = MARKED.get(c);
  if (hit && hit.h === c.html) return hit.t;
  let t = c.text || '';
  try {
    const root = new DOMParser().parseFromString(c.html, 'text/html').body, map = buildMap(root);
    t = markItalics(map.text, italicRanges(map, root));
  } catch { /* keep the plain text */ }
  MARKED.set(c, { h: c.html, t });
  return t;
}

const TENSE = { past: 'past tense', present: 'present tense' };
const POV = { first: 'first person', second: 'second person', third: 'third person' };

/** Detect tense/POV from the manuscript (fast, local, in Rust) and cache it on the book. */
export async function detectStyle(book = S.book) {
  if (!book) return null;
  const words = bookWords(book);
  const d = book.detected;
  if (d && Math.abs(d.sig - words) < Math.max(150, words * 0.1)) return d;
  const texts = book.chapters.map(c => chapterMarked(c)).filter(t => t.trim()).slice(-8).map(t => t.slice(0, 6000));
  if (!texts.length) return (book.detected = { tense: 'unknown', pov: 'unknown', dialect: 'us', confidence: 'low', sig: words });
  const r = await core('style_profile', { texts });
  return (book.detected = { ...r, sig: words });
}

/** The effective style: the writer's explicit choice wins, otherwise what was detected. */
export function effectiveStyle(book = S.book) {
  const st = book?.style || {}, d = book?.detected || {};
  const pick = (k) => (st[k] && st[k] !== 'auto' ? { v: st[k], by: 'set' } : { v: d[k] || 'unknown', by: 'detected' });
  return { tense: pick('tense'), pov: pick('pov'), dialect: pick('dialect'), notes: st.notes || '', d };
}

export function styleText(book = S.book) {
  if (!book) return '';
  const e = effectiveStyle(book), l = [];
  const t = e.tense, p = e.pov;
  if (TENSE[t.v]) l.push(`Tense: ${TENSE[t.v]} (${t.by === 'set' ? 'chosen by the writer' : 'detected from the manuscript'}). All narration stays in ${TENSE[t.v]}; only dialogue may differ.`);
  else l.push('Tense: unclear. Match the most recent paragraph exactly.');
  if (POV[p.v]) l.push(`Point of view: ${POV[p.v]} (${p.by === 'set' ? 'chosen by the writer' : 'detected'}). Never slip out of it.`);
  const dia = S.settings.persona?.dialect;
  const dv = dia && dia !== 'auto' ? dia : e.dialect.v;
  l.push(`Spelling: ${dv === 'uk' ? 'UK' : 'US'} English.`);
  if (e.d?.dialogue_pct != null && e.d.words > 300) l.push(`Dialogue is about ${e.d.dialogue_pct}% of the text; average sentence length ${e.d.avg_sentence} words. Match this rhythm.`);
  if (e.d?.thoughts > 0) l.push(`This book uses italic direct thoughts (${e.d.thoughts} found, shown as *asterisks* in excerpts). First-person present-tense thoughts inside ${POV[p.v] || 'the'} narration are intentional: never flag, rewrite or de-italicise them.`);
  if (e.notes) l.push(`Writer's style notes: ${e.notes}`);
  return l.join('\n');
}

export function metaText(book = S.book) {
  if (!book) return '';
  const l = [`Title: ${book.title}`];
  if (book.author) l.push(`Author: ${book.author}`);
  if (book.genres?.length) l.push(`Genres: ${book.genres.join(', ')}`);
  if (book.tags?.length) l.push(`Tags: ${book.tags.join(', ')}`);
  if (book.warnings?.length) l.push(`Content warnings: ${book.warnings.join(', ')}`);
  if (book.synopsis) l.push(`Synopsis: ${book.synopsis}`);
  l.push(`Length so far: ${bookWords(book)} words in ${book.chapters.length} chapters. Chapters: ${book.chapters.map(c => c.title).join(' | ').slice(0, 800)}`);
  return l.join('\n');
}

/** Everything attached to book-scoped AI calls. */
export async function bookContext(book = S.book) {
  if (book) await detectStyle(book);
  return { persona: personaText(), style: styleText(book), meta: metaText(book), edit_mode: S.settings.ai.edit || 'off' };
}

/** A compact overview of every book for the brainstormer. `focusId` gets extra detail. */
export function libraryContext(focusId, budget = 13000) {
  const books = [...S.books].sort((a, b) => (b.id === focusId) - (a.id === focusId) || b.updated - a.updated).slice(0, 14);
  const parts = books.map(b => {
    const focus = b.id === focusId, e = effectiveStyle(b);
    const l = [`BOOK "${b.title}"${b.author ? ' by ' + b.author : ''} — ${b.status || 'ongoing'}, ${bookWords(b)} words, ${b.chapters.length} chapters${b.genres?.length ? ', ' + b.genres.join('/') : ''}`];
    if (b.synopsis) l.push(`  Synopsis: ${b.synopsis.slice(0, focus ? 900 : 300)}`);
    const st = [TENSE[e.tense.v], POV[e.pov.v]].filter(Boolean).join(', ');
    if (st) l.push(`  Style: ${st}`);
    const cast = b.bible?.cast?.slice(0, focus ? 30 : 8).map(c => c.name + (c.role ? ` (${c.role})` : '')).join(', ');
    if (cast) l.push(`  Cast: ${cast}`);
    if (focus && b.bible?.lore) l.push(`  World rules: ${b.bible.lore.slice(0, 600)}`);
    const beats = (b.plan?.beats || []).slice(0, focus ? 25 : 6).map((x, i) => `${i + 1}. ${x.title}${x.text && focus ? ': ' + x.text.slice(0, 120) : ''}`).join(' | ');
    if (beats) l.push(`  Outline: ${beats}`);
    l.push('  Chapters: ' + b.chapters.slice(0, focus ? 60 : 24).map((c, i) => `${i + 1}. ${c.title} (${c.words || 0}w)`).join('; '));
    if (focus) for (const c of b.chapters.slice(-12)) { const t = (c.text || '').replace(/\s+/g, ' ').trim(); if (t) l.push(`  [${c.title}] ${t.length > 600 ? t.slice(0, 280) + ' … ' + t.slice(-280) : t}`); }
    return l.join('\n');
  });
  let out = '', i = 0;
  for (const p of parts) { if (out.length + p.length > budget && i > 0) { out += `\n(${parts.length - i} more books not shown)`; break; } out += (out ? '\n\n' : '') + p; i++; }
  return out || '(The library is empty.)';
}
