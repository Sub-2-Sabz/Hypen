import { S, saveSettings } from './store.js';
import { applyAppTheme } from './theme.js';
import { clearAutocorrectCache } from './editor.js';
import { h, dialog, field, toast } from './ui.js';

const PROVIDERS = [['anthropic', 'Anthropic (Claude)'], ['openai', 'OpenAI'], ['gemini', 'Google Gemini'], ['openrouter', 'OpenRouter'], ['custom', 'Custom (OpenAI-compatible URL)']];
const sel = (opts, v) => { const s = h('select', { class: 'in' }, opts.map(([a, b]) => h('option', { value: a }, b))); s.value = v; return s; };
const sw = (label, on) => h('label', { class: 'inline' }, h('md-switch', { selected: on }), ` ${label}`);

export function settingsDialog() {
  const s = S.settings, a = s.ai;
  const theme = sel([['system', 'Match system'], ['light', 'Light'], ['dark', 'Dark']], s.theme);
  const seed = h('input', { type: 'color', value: s.seed, class: 'seed' });
  const ac = sw('Autocorrect typos as I type', s.autocorrect);
  const caps = sw('Capitalise sentence starts', s.caps);
  const pairs = h('textarea', { class: 'in', rows: 3, placeholder: 'My own corrections, one per line:\nteh=the\nhypen=HyPen' });
  pairs.value = Object.entries(s.extra).map(([k, v]) => `${k}=${v}`).join('\n');

  const prov = sel(PROVIDERS, a.provider);
  const model = field('Model id', a.model, { 'supporting-text': 'Copy the exact id from your provider\'s docs' });
  const url = field('Base URL (custom / proxy)', a.baseUrl, { placeholder: 'https://example.com/v1' });
  const key = field('API key', a.key, { type: 'password' });
  const idle = field('Suggestion delay (ms)', String(a.idleMs), { type: 'number' });

  const body = h('div', { class: 'form' },
    h('h4', {}, 'Appearance'), theme, h('label', { class: 'inline' }, 'Accent colour ', seed),
    h('h4', {}, 'Writing'), ac, caps, pairs,
    h('h4', {}, 'AI assistant'), h('p', { class: 'muted' }, 'Your key stays on this device and is sent only to the provider you pick.'),
    prov, model, url, key, idle);

  dialog('Settings', body, [{ label: 'Cancel' }, { label: 'Save', fn: async () => {
    s.theme = theme.value; s.seed = seed.value;
    s.autocorrect = ac.querySelector('md-switch').selected;
    s.caps = caps.querySelector('md-switch').selected;
    s.extra = Object.fromEntries(pairs.value.split('\n').map((l) => l.split('=')).filter((p) => p.length === 2 && p[0].trim()).map(([k, v]) => [k.trim().toLowerCase(), v.trim()]));
    Object.assign(a, { provider: prov.value, model: model.value.trim(), baseUrl: url.value.trim(), key: key.value.trim(), idleMs: +idle.value || 1400 });
    clearAutocorrectCache();
    applyAppTheme(s);
    try { await saveSettings(); toast('Settings saved'); } catch (e) { toast(String(e)); }
  } }]);
}
