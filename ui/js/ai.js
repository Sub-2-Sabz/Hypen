// Client side of the AI assistant: calls the provider and keeps findings.
import { voiceBlock } from './voice.js';
import { verifyFindings, cleanContinuation } from './aiguard.js';
import { core, httpPost } from './bridge.js';
import { S, bus, emit, bibleText, outlineText, trackAi } from './state.js';
import { bookContext, personaText, chapterMarked } from './aictx.js';
import { stripMarks } from './thoughts.js';
import { memoryFor } from './bookmem.js';

export const aiReady = () => {
  const a = S.settings.ai;
  return !!a.model && (!!a.key || /localhost|127\.0\.0\.1|192\.168\./.test(a.base_url));
};

/** Which calls see the whole book, and how much of it. */
const VOICE_KINDS = new Set(['ghost', 'suggest', 'fix', 'rewrite', 'charchat']);
const MEMORY_KINDS = { ghost: 'live', suggest: 'live', fix: 'live', rewrite: 'live', charchat: 'live', visualize: 'live', check: 'full', chat: 'full' };

export async function ask(task, payload) {
  const cfg = S.settings.ai;
  const lib = task === 'brainstorm';
  let ctx;
  try { ctx = lib ? { persona: personaText(), edit_mode: cfg.edit || 'off' } : await bookContext(); } catch { ctx = {}; }
  const kind = MEMORY_KINDS[task];
  if (kind && !lib) { try { Object.assign(ctx, memoryFor(kind, `${payload.messages?.at(-1)?.content || ''}\n${payload.before || payload.text || payload.selection || ''}`)); } catch { /* memory is a bonus */ } }
  if (VOICE_KINDS.has(task) && !lib && S.book) { try { const v = voiceBlock(S.book.chapters.map(c => chapterMarked(c)).join('\n\n')); if (v) ctx.voice = v; } catch { /* the voice sample is a bonus */ } }
  const req = await core('ai_request', { cfg, task, payload: { ...ctx, ...payload, bible: lib ? '' : bibleText(), outline: lib ? '' : outlineText() } });
  const res = await httpPost(req.url, req.headers, req.body);
  try {
    const out = await core('ai_parse', { provider: cfg.provider, task, body: res.text });
    if (!payload._silent) trackAi(task, payload._book || (lib ? S.brainstorm.focus : S.book?.id));
    return out;
  } catch (e) {
    if (res.status >= 400 && !/key|quota|model|limit|auth/i.test(e.message)) throw new Error(`The AI service answered with an error (${res.status}). ${e.message}`);
    throw e;
  }
}

export const findings = { local: [], ai: [] };
export function setFindings(kind, list) { findings[kind] = list; emit('findings'); }
export const allFindings = () => [...findings.ai, ...findings.local];

/** Offline continuity check across every chapter, against the story bible. */
export async function localContinuity() {
  const b = S.book;
  if (!b) return;
  const list = await core('continuity', { chapters: b.chapters.map(c => ({ title: c.title, text: c.text || '' })), cast: b.bible.cast });
  setFindings('local', list.map(f => ({ ...f, src: 'local' })));
}

/** Ask the model to look for plot holes. `live` checks only the newest passage. */
export async function storyCheck({ live = false } = {}) {
  const b = S.book;
  const i = b.chapters.findIndex(c => c.id === S.chapterId);
  const cur = b.chapters[i];
  const curText = chapterMarked(cur);
  const text = curText.slice(live ? -1800 : -7000);
  if (text.trim().length < 40) return [];
  const before = curText.slice(0, curText.length - text.length).slice(-3000);
  const prev = b.chapters.slice(0, i).map(c => `[${c.title}] ${chapterMarked(c).slice(-1200)}`).join('\n').slice(-6000);
  const r = await ask('check', { text, earlier: `${prev}\n${before}`.trim() });
  // Keep only warnings that quote real text from this chapter or the earlier text the AI was shown.
  const real = verifyFindings(r.findings, stripMarks(text), stripMarks(`${prev}\n${before}`));
  const list = real.map(f => ({ ...f, quote: stripMarks(f.quote || ''), src: 'ai', chapter: i }));
  setFindings('ai', list);
  return list;
}
export const onFindings = (f) => bus.addEventListener('findings', f);
