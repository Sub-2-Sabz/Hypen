// Back-button stack. Anything that can be dismissed (sheet, find bar, popup) registers a closer here;
// the Android back button, the browser Escape route and in-app back arrows all pop the same stack.
const stack = [];

/** Register a closer. Returns a function that unregisters it (safe to call twice). */
export function pushBack(fn) {
  stack.push(fn);
  return () => { const i = stack.lastIndexOf(fn); if (i >= 0) stack.splice(i, 1); };
}
/** Run the most recent closer. Returns true if something was closed. */
export function popBack() {
  const fn = stack.pop();
  if (!fn) return false;
  try { fn(); } catch (e) { console.error(e); }
  return true;
}
export const hasLayers = () => stack.length > 0;
