// Motion that answers what you do: ripples on touch, app bars that lift when content scrolls under them,
// a floating button that shrinks while you scroll down, and the direction of screen changes.
const off = () => document.documentElement.dataset.motion === 'off';
const lively = () => document.documentElement.dataset.motion === 'full';

/** Screens slide in from the side you are heading to. Lower rank means closer to the library. */
const RANK = { library: 0, brainstorm: 1, words: 1, stats: 1, settings: 1, write: 2, plan: 3, cast: 4, assistant: 5, publish: 6 };
export function direction(from, to) {
  const globals = ['brainstorm', 'words', 'stats', 'settings'];
  if (globals.includes(from) && !globals.includes(to)) return 'back';   // leaving a tool returns to where you were
  return (RANK[to] ?? 2) < (RANK[from] ?? 2) ? 'back' : 'fwd';
}
export const setDirection = (from, to) => { document.documentElement.dataset.dir = direction(from, to); };

export function initMotion() {
  keepFocusVisible();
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

/** A sliding highlight behind the active dock item. It starts where the last one was and glides to the new one. */
export function initDock(nav) {
  if (!nav) return;
  const btns = [...nav.querySelectorAll('button')];
  const idx = btns.findIndex(b => b.getAttribute('aria-current') === 'page');
  nav.querySelector('.dock-blob')?.remove();
  if (idx < 0) { window.__dockIdx = undefined; return; }
  const blob = document.createElement('span'); blob.className = 'dock-blob'; blob.setAttribute('aria-hidden', 'true'); nav.prepend(blob);
  const place = (i) => { const b = btns[i]; if (!b) return; blob.style.width = b.offsetWidth + 'px'; blob.style.transform = `translateX(${b.offsetLeft}px)`; };
  const from = window.__dockIdx ?? idx;
  blob.style.transition = 'none'; place(Math.min(from, btns.length - 1)); void blob.offsetWidth; blob.style.transition = '';
  requestAnimationFrame(() => place(idx));
  window.__dockIdx = idx;
}

/** Turn the page when moving between chapters: forward lifts the page from the right, back from the left. */
export function turnPage(desk, dir) {
  if (!desk || off() || !dir) return;
  desk.dataset.turn = dir; void desk.offsetWidth;
  clearTimeout(desk._turn); desk._turn = setTimeout(() => { delete desk.dataset.turn; }, 650);
}

/** Keep a focused text box in view above the keyboard inside sheets and chat composers. */
export function keepFocusVisible() {
  document.addEventListener('focusin', (e) => {
    const t = e.target;
    if (!t?.matches?.('input, textarea, [contenteditable="true"]') || !t.closest('#layer, .composer')) return;
    setTimeout(() => { try { t.scrollIntoView({ block: 'nearest', behavior: off() ? 'auto' : 'smooth' }); } catch {} }, 380);
  });
}

/** A burst of cut-corner shards, like the logo's corner breaking off. Used when the daily goal is reached. */
export function celebrate(x = innerWidth / 2, y = innerHeight / 2) {
  if (!lively()) return; // the shard burst is a Lively-only treat
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:300;overflow:hidden';
  for (let i = 0; i < 26; i++) {
    const p = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 190, sz = 8 + Math.random() * 12;
    p.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${sz}px;height:${sz}px;background:var(--on);clip-path:polygon(0 0,100% 0,100% 100%);opacity:.95`;
    layer.append(p);
    p.animate([{ transform: 'translate(-50%,-50%) rotate(0) scale(.2)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d - 60}px)) rotate(${(Math.random() - .5) * 720}deg) scale(1)`, opacity: 1, offset: .55 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.15}px), calc(-50% + ${Math.sin(a) * d + 120}px)) rotate(${(Math.random() - .5) * 900}deg) scale(.6)`, opacity: 0 }], { duration: 1300 + Math.random() * 500, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 2000);
}
