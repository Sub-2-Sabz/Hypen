// Animation helpers for the Characters tab. Each one is self-contained and falls back to "no animation"
// when the person turned motion off or asked their phone for reduced motion.
const SVG = 'http://www.w3.org/2000/svg';
export const still = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const svg = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kids); return e; };

/** Give each child a --i index so CSS can stagger them. */
export const stagger = (parent, sel = ':scope > *') => { parent.querySelectorAll(sel).forEach((el, i) => el.style.setProperty('--i', i)); return parent; };

/**
 * FLIP: animate `el` from where it used to be (`first`, a DOMRect) to where it is now.
 * Used to grow a card's photo into the page header.
 */
export function flip(first, el, { duration = 520, easing = 'cubic-bezier(.22,1,.36,1)' } = {}) {
  if (still() || !first || !el?.isConnected) return null;
  const last = el.getBoundingClientRect();
  if (!last.width || !last.height) return null;
  const dx = first.left - last.left, dy = first.top - last.top, sx = first.width / last.width, sy = first.height / last.height;
  return el.animate([{ transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: 'top left', transform: 'none' }], { duration, easing });
}

/** A photo that flies in an arc from one element to another, then fades. Resolves when it lands. */
export function fly(from, to, src, { duration = 650 } = {}) {
  if (still() || !from?.isConnected || !to?.isConnected) return Promise.resolve();
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const ghost = document.createElement('img');
  ghost.src = src; ghost.className = 'fly-ghost';
  Object.assign(ghost.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.append(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2), s = Math.max(.2, b.width / a.width);
  const anim = ghost.animate([
    { transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 },
    { transform: `translate(${dx * .5}px, ${dy * .5 - 70}px) scale(${(1 + s) / 2 + .1}) rotate(-6deg)`, opacity: 1, offset: .55 },
    { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0)`, opacity: .0 }], { duration, easing: 'cubic-bezier(.4,0,.2,1)' });
  return anim.finished.catch(() => {}).then(() => ghost.remove());
}

/** 3D tilt that follows the pointer, with a moving glare. Returns a cleanup function. */
export function tilt(el, { max = 9 } = {}) {
  if (still() || !matchMedia('(hover: hover)').matches) return () => {};
  const move = (e) => {
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--ry', ((x - .5) * max * 2).toFixed(2) + 'deg'); el.style.setProperty('--rx', ((.5 - y) * max * 2).toFixed(2) + 'deg');
    el.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
  };
  const leave = () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };
  el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave);
  return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); };
}

/** Radar chart for 3 to 8 scores (0-100). The shape grows from the centre and the dots pop in one by one. */
export function radar(entries, size = 260) {
  const n = entries.length, c = size / 2, R = size * 0.34;
  const pt = (i, v) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [c + Math.cos(a) * R * v, c + Math.sin(a) * R * v]; };
  const poly = (v) => entries.map((e, i) => pt(i, v ?? e[1] / 100).join(',')).join(' ');
  const rings = [.25, .5, .75, 1].map(v => svg('polygon', { points: entries.map((_, i) => pt(i, v).join(',')).join(' '), class: 'rd-ring' }));
  const axes = entries.map((_, i) => { const [x, y] = pt(i, 1); return svg('line', { x1: c, y1: c, x2: x, y2: y, class: 'rd-axis' }); });
  const shape = svg('polygon', { points: poly(), class: 'rd-shape' });
  const dots = entries.map((e, i) => { const [x, y] = pt(i, e[1] / 100); const d = svg('circle', { cx: x, cy: y, r: 4.5, class: 'rd-dot' }); d.style.setProperty('--i', i); return d; });
  const labels = entries.map((e, i) => { const [x, y] = pt(i, 1.2); const t = svg('text', { x, y, class: 'rd-label', 'text-anchor': Math.abs(x - c) < 4 ? 'middle' : x > c ? 'start' : 'end', 'dominant-baseline': 'middle' }, document.createTextNode(`${e[0]} ${e[1]}`)); return t; });
  const root = svg('svg', { viewBox: `-72 -14 ${size + 144} ${size + 28}`, class: 'radar', role: 'img', 'aria-label': 'Personality scores: ' + entries.map(e => `${e[0]} ${e[1]}`).join(', ') }, ...rings, ...axes, shape, ...dots, ...labels);
  return root;
}

/** Cycle short captions in `el` (for the "building the sheet" screen). Returns stop(). */
export function captions(el, lines, every = 1400) {
  let i = 0, t;
  const show = () => { el.classList.remove('cap-in'); void el.offsetWidth; el.textContent = lines[i % lines.length]; el.classList.add('cap-in'); i++; };
  show(); t = setInterval(show, every);
  return () => clearInterval(t);
}
