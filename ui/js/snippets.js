// Snippets: type a short code that starts with ";" (like ;sb) and a space, and it expands in place.
// Pure functions so they can be tested without a browser.

export const DEFAULT_SNIPPETS = [
  { t: ';sb', x: '* * *' },
  { t: ';em', x: '—' },
  { t: ';ell', x: '…' },
];

/** A trigger is ";" plus 1-12 letters or digits. */
export const validTrigger = (t) => /^;[\p{L}\p{N}]{1,12}$/u.test(t);

/**
 * If the text before the caret ends with a trigger plus a boundary character, return the edit that expands it.
 * `before` includes the boundary character just typed. Offsets are UTF-16 units into `before`.
 */
export function expandAt(before, snippets) {
  const m = /(^|[\s(“"‘'])(;[\p{L}\p{N}]{1,12})([\s.,;:!?)])$/u.exec(before);
  if (!m) return null;
  const hit = (snippets || []).find(s => s.t.toLowerCase() === m[2].toLowerCase());
  if (!hit) return null;
  const to = before.length - m[3].length;
  return { from: to - m[2].length, to, text: hit.x };
}

/** Add or replace a snippet. Returns an error string, or '' when it was saved. */
export function saveSnippet(list, t, x) {
  t = String(t || '').trim();
  if (!t.startsWith(';')) t = ';' + t;
  if (!validTrigger(t)) return 'A code is ; plus up to 12 letters or numbers, like ;sb.';
  if (!String(x || '').trim()) return 'Add the text it should expand to.';
  const i = list.findIndex(s => s.t.toLowerCase() === t.toLowerCase());
  if (i >= 0) list[i] = { t, x }; else list.push({ t, x });
  return '';
}
