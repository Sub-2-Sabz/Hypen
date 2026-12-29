// Safety nets around what the AI returns. Models sometimes echo the last words, add markdown, or quote text that
// is not in the manuscript. These pure functions clean that up before anything reaches the page.

const norm = (s) => String(s || '').toLowerCase().replace(/[“”„‟"]/g, '"').replace(/[‘’‚‛']/g, "'").replace(/[—–]/g, '-').replace(/\s+/g, ' ').trim();
const words = (s) => norm(s).replace(/[^\p{L}\p{N}' -]/gu, ' ').split(/\s+/).filter(Boolean);

/** Remove markdown the AI should not use, but keep *asterisk* thoughts (the app turns those into italics). */
export function stripMarkdown(t) {
  return String(t || '').replace(/```[\s\S]*?```/g, '').replace(/`([^`]*)`/g, '$1').replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/^\s*[-•]\s+/gm, '');
}

/**
 * Clean a ghost-text continuation: no markdown, no preamble ("Here is..."), no repeated lead-in, one paragraph.
 * Returns '' when nothing usable is left.
 */
export function cleanContinuation(text, before = '') {
  let t = stripMarkdown(text).trim();
  for (let i = 0; i < 3; i++) t = t.replace(/^\s*(here(?:'s| is)[^:\n]*:|continuation:|sure[,!.]?|certainly[,!.]?|okay[,!.]?)\s*/i, '');
  t = t.replace(/^["“]+|["”]+$/g, '').replace(/\s*\n+\s*/g, ' ').trim();
  if (!t) return '';
  // If the model starts by repeating the end of the passage, drop the repeated part.
  const tail = words(before).slice(-8), head = words(t);
  for (let n = Math.min(tail.length, head.length, 8); n >= 3; n--) {
    if (tail.slice(-n).join(' ') === head.slice(0, n).join(' ')) {
      let seen = 0, i = 0;
      const re = /\S+/g; let m;
      while ((m = re.exec(t)) && seen < n) { seen++; i = re.lastIndex; }
      t = t.slice(i).trim();
      break;
    }
  }
  if (!t || words(t).length < 1) return '';
  // A continuation that is only a copy of text already written is useless.
  if (norm(before).includes(norm(t)) && words(t).length > 3) return '';
  return t;
}

/** True if `quote` really appears in `haystack` (ignoring case, curly quotes, dashes and spacing). */
export function quoteExists(quote, haystack) {
  const q = norm(String(quote).replace(/\*/g, '')).replace(/^["'\s]+|["'\s….,;:!?]+$/g, '');
  return q.length >= 6 && norm(String(haystack).replace(/\*/g, '')).includes(q);
}

/**
 * Keep only findings that quote real text. A plot-hole warning that points at words which are not on the page is
 * a guess, so it is dropped. Duplicates are merged. `sources` are the texts a quote may come from.
 */
export function verifyFindings(findings, ...sources) {
  const seen = new Set(), out = [];
  for (const f of findings || []) {
    const quote = String(f.quote || '').trim();
    if (!f.msg || !sources.some(s => quoteExists(quote, s))) continue;
    const key = norm(quote) + '|' + (f.kind || '');
    if (seen.has(key)) continue; seen.add(key);
    out.push({ ...f, msg: stripMarkdown(f.msg).trim(), fix: f.fix ? stripMarkdown(f.fix).trim() : f.fix });
  }
  return out;
}
