// The author's voice, measured, so the AI can match it. Cached per text so live calls stay fast.
import { styleOf } from './recapcore.js';

const cache = new Map();
const keyOf = (t) => t.length + ':' + t.slice(0, 40) + t.slice(-40);

/** A short description of how the author writes, plus a sample of their own prose. Returns '' for very short text. */
export function voiceBlock(fullText, sampleChars = 700) {
  const t = String(fullText || '').replace(/\*/g, '');
  if (t.length < 500) return '';
  const k = keyOf(t);
  let s = cache.get(k);
  if (s === undefined) { s = styleOf(t.slice(-14000)); cache.clear(); cache.set(k, s); }
  const sample = t.slice(0, -1).slice(-sampleChars).replace(/^\S*\s/, '').trim();
  const bits = s ? [`sentences average ${s.avg} words`, `${s.dialogue}% of the text is dialogue`, s.adverbPer1k > 14 ? 'adverbs are used freely' : s.adverbPer1k <= 6 ? 'adverbs are rare' : null, s.dashes > 6 ? 'em dashes are common' : null, s.ellipses > 6 ? 'ellipses are common' : null].filter(Boolean) : [];
  return `${bits.length ? `Measured from the manuscript: ${bits.join('; ')}.\n` : ''}A sample of how the author writes (match this rhythm and diction, never copy it):\n"${sample}"`;
}
