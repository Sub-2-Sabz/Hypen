// Writing aids: focus mode (soften everything but the paragraph you are in) and typewriter scrolling
// (keep the line you are writing near the middle of the screen). Both follow the caret and read the
// settings each time, so switching them in Settings works at once.
import { S } from './state.js';

/** How far to scroll so the caret sits near `ratio` of the way down the desk. 0 inside the dead zone. */
export function scrollDelta(caretTop, deskTop, deskHeight, ratio = 0.4, dead = 28) {
  const d = caretTop - (deskTop + deskHeight * ratio);
  return Math.abs(d) <= dead ? 0 : d;
}

export function initFocus(body, desk) {
  let current = null, raf = 0;
  const blockOf = (node) => { let n = node?.nodeType === 3 ? node.parentNode : node; while (n && n.parentNode !== body) n = n.parentNode; return n && n.parentNode === body ? n : null; };
  const run = () => {
    raf = 0;
    const sel = getSelection();
    if (!sel?.rangeCount || !body.contains(sel.anchorNode)) return;
    const on = S.settings.focus === 'paragraph';
    body.classList.toggle('focus', on);
    const blk = blockOf(sel.anchorNode);
    if (blk !== current) { current?.classList.remove('cur'); current = on ? blk : null; current?.classList.add('cur'); }
    else if (!on && current) { current.classList.remove('cur'); current = null; }
    if (S.settings.typewriter && document.activeElement === body) {
      const r = sel.getRangeAt(0).cloneRange(); r.collapse(false);
      const rect = r.getClientRects()[0] || (blk || body).getBoundingClientRect();
      const d = scrollDelta(rect.top, desk.getBoundingClientRect().top, desk.clientHeight);
      if (d) desk.scrollBy({ top: d, behavior: 'auto' });
    }
  };
  document.addEventListener('selectionchange', () => { if (!raf) raf = requestAnimationFrame(run); });
  body.addEventListener('blur', () => { current?.classList.remove('cur'); current = null; body.classList.remove('focus'); });
}
