// One menu for everything the AI can do to the text you are writing.
// `ACTIONS` is plain data so the menu, the tests and any other screen share it.
import { h, ic, btn, sheet, field, input } from './lib.js';

export const ACTIONS = [
  { id: 'fix', label: 'Fix grammar', hint: 'Spelling and grammar only', ico: 'check', ask: 'Fix grammar and spelling only. Change nothing else.' },
  { id: 'tight', label: 'Tighter', hint: 'Cut filler, keep the voice', ico: 'wand', ask: 'Make it tighter and cut filler without changing the voice.' },
  { id: 'vivid', label: 'More vivid', hint: 'Concrete, specific detail', ico: 'bulb', ask: 'Make it more vivid with concrete, specific detail. Do not add new plot events.' },
  { id: 'sense', label: 'Add senses', hint: 'Sound, smell, touch, taste', ico: 'flame', ask: 'Add one or two sensory details (sound, smell, touch or taste) that fit the scene. Keep it the same length or a little longer.' },
  { id: 'show', label: 'Show, don’t tell', hint: 'Turn statements into action', ico: 'scan', ask: 'Rewrite so emotions and facts are shown through action, body language and detail instead of stated outright.' },
  { id: 'expand', label: 'Expand', hint: 'A fuller version', ico: 'up2', ask: 'Expand this into a fuller version with more detail and beat-by-beat pacing. Keep the events the same.' },
  { id: 'short', label: 'Shorten', hint: 'About half the length', ico: 'down', ask: 'Shorten to about half the length. Keep the key beats and the voice.' },
  { id: 'dialogue', label: 'Polish dialogue', hint: 'Natural, distinct voices', ico: 'chat', ask: 'Polish the dialogue so each speaker sounds distinct and natural. Trim stiff lines and over-long tags. Keep the meaning.' },
  { id: 'dark', label: 'Darker tone', hint: 'Tenser, heavier', ico: 'warn', ask: 'Rewrite in a darker, tenser tone without changing events.' },
  { id: 'light', label: 'Lighter tone', hint: 'Warmer, a touch of humour', ico: 'home', ask: 'Rewrite in a lighter, warmer tone with a touch of humour without changing events.' },
  { id: 'flow', label: 'Improve flow', hint: 'Vary sentence rhythm', ico: 'refresh', ask: 'Improve the flow by varying sentence length and rhythm. Keep the wording close.' },
  { id: 'describe', label: 'Describe it', hint: 'Paint the place or person', ico: 'image', ask: 'Write a short, vivid description of the person, object or place in the text. Keep it consistent with everything already said about them.' },
];

/** Find an action by id. */
export const actionById = (id) => ACTIONS.find(a => a.id === id);

/**
 * Opens the menu. `api` supplies what it can do:
 *   rewrite(instruction), hasSelection(), selectBlock(), continueNow(), ideasNow(), askAbout()
 */
export function aiActionsSheet(api) {
  const box = input({ placeholder: 'Or tell it what to do…', 'aria-label': 'Your own instruction' });
  const run = (instruction) => { if (!api.hasSelection() && !api.selectBlock()) return; s.close(); api.rewrite(instruction); };
  const grid = h('div', { class: 'ai-grid' }, ACTIONS.map(a => h('button', { class: 'ai-act sl', onClick: () => run(a.ask) },
    h('span', { class: 'ai-act-ico' }, ic(a.ico)), h('span', { class: 'ai-act-body' }, h('span', { class: 'ai-act-t' }, a.label), h('span', { class: 't-small muted' }, a.hint)))));
  const note = h('p', { class: 't-small muted' }, api.hasSelection() ? 'These change the text you selected.' : 'Nothing selected, so these change the paragraph you are in.');
  const s = sheet({ title: 'AI actions', cls: 'ai-sheet', body: h('div', { class: 'col', style: { gap: '12px' } },
    h('div', { class: 'row', style: { gap: '8px' } },
      btn('Continue from here', () => { s.close(); api.continueNow(); }, '', 'write'),
      btn('Ideas', () => { s.close(); api.ideasNow(); }, 'outlined', 'bulb'),
      api.hasSelection() ? btn('Ask about it', () => { s.close(); api.askAbout(); }, 'outlined', 'chat') : null),
    note, grid,
    field('Your own', h('div', { class: 'row', style: { gap: '8px' } }, box, btn('Go', () => { if (box.value.trim()) run(box.value.trim()); }, '', 'check')))) });
  return s;
}
