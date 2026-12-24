// Motion that answers what you do: ripples on touch, app bars that lift when content scrolls under them,
// a floating button that shrinks while you scroll down, and the direction of screen changes.
const off = () => document.documentElement.dataset.motion === 'off';

/** Screens slide in from the side you are heading to. Lower rank means closer to the library. */
const RANK = { library: 0, brainstorm: 1, words: 1, stats: 1, settings: 1, write: 2, plan: 3, cast: 4, assistant: 5, publish: 6 };
export function direction(from, to) {
  const globals = ['brainstorm', 'words', 'stats', 'settings'];
  if (globals.includes(from) && !globals.includes(to)) return 'back';   // leaving a tool returns to where you were
  return (RANK[to] ?? 2) < (RANK[from] ?? 2) ? 'back' : 'fwd';
}
export const setDirection = (from, to) => { document.documentElement.dataset.dir = direction(from, to); };

export function initMotion() {
  // ripple
  document.addEventListener('pointerdown', (e) => {
    if (off() || e.button > 0) return;
    const el = e.target.closest?.('.sl');
    if (!el || el.disabled || el.matches('.li:has(input)')) return;
    const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
    const s = document.createElement('span');
    s.className = 'rip'; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    el.append(s);
    s.addEventListener('animationend', () => s.remove(), { once: true });
    setTimeout(() => s.remove(), 900);
  }, { passive: true });
  // app bar lift + floating button shrink
  const last = new WeakMap();
  document.addEventListener('scroll', (e) => {
    const sc = e.target; if (!sc?.classList?.contains('scroll')) return;
    const view = sc.closest('.view'); if (!view) return;
    const top = sc.scrollTop, prev = last.get(sc) ?? 0; last.set(sc, top);
    view.querySelector('.appbar')?.toggleAttribute('data-elev', top > 4);
    const fab = view.querySelector('.fab');
    if (fab) { if (top > prev + 2 && top > 60) fab.classList.add('mini'); else if (top < prev - 2 || top < 20) fab.classList.remove('mini'); }
  }, { capture: true, passive: true });
}
