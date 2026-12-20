// Settings: appearance, autocorrect, AI, dictionary.
import { ask } from './ai.js';
import { h, ic, icon, iconBtn, btn, sheet, toast, field, input, select, seg, switchRow, fmt } from './lib.js';
import { S, saveSettings } from './state.js';

const MODELS = { openai: ['gpt-4o-mini', 'gpt-4o'], anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5'], gemini: ['gemini-2.0-flash', 'gemini-1.5-pro'] };

export function settingsView(back) {
  const root = h('div', { class: 'view' });
  const set = (path, v) => { const k = path.split('.'); let o = S.settings; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; saveSettings(); };
  function draw() {
    const s = S.settings, a = s.autocorrect, ai = s.ai;
    const sw = (label, sub, path, val) => switchRow(label, sub, val, v => set(path, v));
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', back), h('div', { class: 'title' }, 'Settings')),
      h('div', { class: 'scroll' }, h('div', { class: 'wide', style: { paddingBottom: '64px' } },
        h('div', { class: 'sect' }, 'Appearance'),
        h('div', { style: { padding: '0 16px' } }, seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, v => set('theme', v))),
        switchRow('White paper in dark mode', 'Like the logo: a bright page on black', s.paper === 'white', v => set('paper', v ? 'white' : 'match')),
        h('div', { style: { padding: '0 16px' } },
          field('Text size', input({ type: 'range', min: 15, max: 26, value: s.fontSize, style: { padding: 0 }, onInput: e => set('fontSize', +e.target.value) })),
          field('Line spacing', input({ type: 'range', min: 1.3, max: 2.2, step: .05, value: s.lineHeight, style: { padding: 0 }, onInput: e => set('lineHeight', +e.target.value) })),
          field('Page width', input({ type: 'range', min: 520, max: 980, step: 20, value: s.pageWidth, style: { padding: 0 }, onInput: e => set('pageWidth', +e.target.value) }))),
        sw('Indent first line', 'Book-style paragraphs with no gaps (display only)', 'indent', s.indent),
        h('div', { class: 'sect' }, 'Autocorrect and format'),
        sw('Smart quotes', '“curly” quotes and apostrophes as you type', 'autocorrect.smart_quotes', a.smart_quotes),
        sw('Dashes and ellipses', '-- becomes —, ... becomes …', 'autocorrect.dashes', a.dashes),
        sw('Capitalize sentences', 'Also fixes a lowercase “i”', 'autocorrect.capitalize', a.capitalize),
        sw('Fix common typos', 'teh → the, dont → don’t, and 150 more', 'autocorrect.typos', a.typos),
        sw('Tidy spacing', 'Double spaces and spaces before punctuation', 'autocorrect.spacing', a.spacing),
        sw('Aggressive spelling fixes', 'Also correct near-misses when there is one clear answer. May touch invented words.', 'autocorrect.aggressive', a.aggressive),
        sw('Underline misspellings', null, 'spell', s.spell),
        sw('Style hints', 'Repeated words, filler, long sentences, dialogue tags', 'style', s.style),
        h('div', { class: 'sect' }, 'AI assistant'),
        h('div', { style: { padding: '0 16px' } },
          h('p', { class: 't-small muted' }, 'Bring your own key. It is stored only on this device and sent only to the provider you choose. Your text is sent to that provider to get suggestions.'),
          field('Provider', select([['openai', 'OpenAI or compatible (OpenRouter, Groq, Ollama…)'], ['anthropic', 'Anthropic'], ['gemini', 'Google Gemini']], ai.provider, v => { set('ai.provider', v); if (!ai.model) set('ai.model', MODELS[v][0]); draw(); })),
          field('Model', input({ value: ai.model, placeholder: MODELS[ai.provider][0], list: 'models', autocapitalize: 'off', onChange: e => set('ai.model', e.target.value.trim()) })),
          h('datalist', { id: 'models' }, MODELS[ai.provider].map(m => h('option', { value: m }))),
          field('API key', input({ type: 'password', value: ai.key, autocomplete: 'off', autocapitalize: 'off', onChange: e => set('ai.key', e.target.value.trim()) })),
          ai.provider === 'openai' && field('Base address (optional)', input({ value: ai.base_url, placeholder: 'https://openrouter.ai/api/v1 or http://localhost:11434/v1', autocapitalize: 'off', onChange: e => set('ai.base_url', e.target.value.trim()) })),
          h('div', { style: { padding: '8px 0' } }, btn('Test connection', async () => { try { toast('Testing…'); const r = await ask('chat', { messages: [{ role: 'user', content: 'Reply with the single word: ready' }], max_tokens: 20 }); toast('Connected: ' + r.text.trim().slice(0, 40)); } catch (e) { toast(e.message); } }, 'tonal'))),
        sw('Live suggestions', 'Offer the next lines when you pause', 'ai.live', ai.live),
        sw('Live story checks', 'Warn about plot holes and contradictions while you write', 'ai.check', ai.check),
        h('div', { class: 'sect' }, 'Profile'),
        h('div', { style: { padding: '0 16px' } }, field('Pen name', input({ value: s.author, placeholder: 'Used for new books', onChange: e => set('author', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, `Dictionary (${fmt(s.dict.length)} words)`),
        h('div', { class: 'row wrap', style: { padding: '0 16px' } }, s.dict.length ? s.dict.slice(0, 60).map(w => h('button', { class: 'chip sl', 'aria-label': `Remove ${w}`, onClick: () => { s.dict.splice(s.dict.indexOf(w), 1); saveSettings(); draw(); } }, w, ic('close'))) : h('p', { class: 't-small muted' }, 'Words you add while writing appear here. Character and place names are added automatically.')),
        h('div', { class: 'sect' }, 'About'),
        h('div', { style: { padding: '0 16px 24px' }, class: 't-small muted' }, 'HyPen 0.1. Your books stay on this device.'))));
  }
  return { el: root, show: draw };
}
