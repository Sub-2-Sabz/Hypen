// Settings: appearance, autocorrect, AI, dictionary.
import { ask } from './ai.js';
import { h, ic, icon, iconBtn, btn, sheet, toast, field, input, textarea, select, seg, switchRow, fmt } from './lib.js';
import { TONES, LENGTHS, INITIATIVE, EDIT_MODES } from './aictx.js';
import { S, saveSettings } from './state.js';
import { PRESETS, presetOf, applyPreset, listModels } from './providers.js';
import { typographySheet } from './typography.js';
import { stack } from './fonts.js';

export function settingsView(back) {
  const root = h('div', { class: 'view' });
  const set = (path, v) => { const k = path.split('.'); let o = S.settings; while (k.length > 1) o = o[k.shift()]; o[k[0]] = v; saveSettings(); };
  function draw() {
    const s = S.settings, a = s.autocorrect, ai = s.ai;
    const preset = presetOf(ai);
    const models = [...new Set([ai.model, ...(ai.fetched?.[preset] || []), ...PRESETS[preset].models].filter(Boolean))];
    const sw = (label, sub, path, val) => switchRow(label, sub, val, v => set(path, v));
    root.replaceChildren(
      h('div', { class: 'appbar' }, iconBtn('back', 'Back', back), h('div', { class: 'title' }, 'Settings')),
      h('div', { class: 'scroll' }, h('div', { class: 'wide', style: { paddingBottom: '64px' } },
        h('div', { class: 'sect' }, 'Appearance'),
        h('div', { style: { padding: '0 16px' } }, seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], s.theme, v => set('theme', v))),
        switchRow('White paper in dark mode', 'Like the logo: a bright page on black', s.paper === 'white', v => set('paper', v ? 'white' : 'match')),
        h('button', { class: 'li sl', onClick: typographySheet }, h('span', { class: 'grow' }, 'Page and text', h('div', { class: 'sub', style: { fontFamily: stack(s.font) } }, `${s.font || 'Book serif'} · ${s.fontSize}px · font, spacing, page colour`)), ic('chev')),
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
          field('Provider', select(Object.entries(PRESETS).map(([k, p]) => [k, p.label]), preset, v => { applyPreset(ai, v); saveSettings(); draw(); })),
          field('Model', select(models.map(m => [m, m]), ai.model, v => { set('ai.model', v); draw(); })),
          field('Or type a model name', input({ value: models.includes(ai.model) ? '' : ai.model, placeholder: 'e.g. ' + (PRESETS[preset].models[0] || 'my-model'), autocapitalize: 'off', autocomplete: 'off', onChange: e => { if (e.target.value.trim()) { set('ai.model', e.target.value.trim()); draw(); } } })),
          field('API key', input({ type: 'password', value: ai.key, autocomplete: 'off', autocapitalize: 'off', onChange: e => set('ai.key', e.target.value.trim()) })),
          (preset === 'custom' || preset === 'ollama') && field('Base address', input({ value: ai.base_url, placeholder: 'https://example.com/v1', autocapitalize: 'off', onChange: e => set('ai.base_url', e.target.value.trim()) })),
          h('div', { class: 'row wrap', style: { padding: '8px 0' } },
            btn('Load my models', async () => { try { toast('Asking ' + PRESETS[preset].label + '…'); const l = await listModels(ai); if (!l.length) throw new Error('The service returned no models.'); (ai.fetched ||= {})[preset] = l; saveSettings(); draw(); toast(`${l.length} models loaded.`); } catch (e) { toast(e.message + ' Check the key and address.'); } }, 'outlined'),
            btn('Test connection', async () => { try { toast('Testing…'); const r = await ask('chat', { messages: [{ role: 'user', content: 'Reply with the single word: ready' }], max_tokens: 20 }); toast('Connected: ' + r.text.trim().slice(0, 40)); } catch (e) { toast(e.message); } }, 'tonal'))),
        sw('Ghost text', 'Grey continuation after your cursor. Tab or Accept to take it.', 'ai.ghost', ai.ghost),
        sw('Live story checks', 'Underline plot holes and contradictions as you write', 'ai.check', ai.check),
        sw('Auto-fix with undo', 'Polish each finished sentence. One tap undoes it.', 'ai.autofix', ai.autofix),
        sw('Suggestion options', 'Also offer three alternative continuations', 'ai.live', ai.live),
        h('div', { style: { padding: '0 16px' } }, field('Suggest after I pause for', select([['1000', '1 second'], ['1500', '1.5 seconds'], ['2500', '2.5 seconds'], ['4000', '4 seconds']], String(ai.delay || 1500), v => set('ai.delay', +v)))),
        h('div', { class: 'sect' }, 'AI editing'),
        h('div', { style: { padding: '0 16px' } }, h('p', { class: 't-small muted', style: { marginBottom: '10px' } }, 'Whether the chat and the Brainstormer may change your chapters, details and books. Every change is saved to Version history first.'),
          seg(EDIT_MODES, ai.edit || 'off', v => set('ai.edit', v))),
        h('div', { class: 'sect' }, 'You and your AI'),
        h('div', { style: { padding: '0 16px' }, class: 'stack' },
          h('p', { class: 't-small muted' }, 'The AI reads this in every chat and suggestion, so it works the way you do.'),
          field('Your name', input({ value: s.persona.name, placeholder: 'What should it call you?', onChange: e => set('persona.name', e.target.value.trim()) })),
          field('About you and your writing', textarea({ rows: 3, value: s.persona.about, placeholder: 'e.g. I write LitRPG with dry humour. Readers are mostly teenagers.', onChange: e => set('persona.about', e.target.value.trim()) })),
          field('Tone', select(TONES, s.persona.tone, v => set('persona.tone', v))),
          field('Reply length', select(LENGTHS, s.persona.length, v => set('persona.length', v))),
          field('When something is unclear', select(INITIATIVE, s.persona.initiative, v => set('persona.initiative', v))),
          field('Spelling in what it writes', seg([['auto', 'Match book'], ['us', 'US'], ['uk', 'UK']], s.persona.dialect, v => set('persona.dialect', v))),
          field('Content', select([['any', 'No preference'], ['clean', 'Keep it clean'], ['mature', 'Mature themes are fine']], s.persona.rating, v => set('persona.rating', v))),
          field('Standing instructions', textarea({ rows: 3, value: s.persona.notes, placeholder: 'e.g. Never use the word “suddenly”. Keep dialogue punchy.', onChange: e => set('persona.notes', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, 'Profile'),
        h('div', { style: { padding: '0 16px' } }, field('Pen name', input({ value: s.author, placeholder: 'Used for new books', onChange: e => set('author', e.target.value.trim()) }))),
        h('div', { class: 'sect' }, `Dictionary (${fmt(s.dict.length)} words)`),
        h('div', { class: 'row wrap', style: { padding: '0 16px' } }, s.dict.length ? s.dict.slice(0, 60).map(w => h('button', { class: 'chip sl', 'aria-label': `Remove ${w}`, onClick: () => { s.dict.splice(s.dict.indexOf(w), 1); saveSettings(); draw(); } }, w, ic('close'))) : h('p', { class: 't-small muted' }, 'Words you add while writing appear here. Character and place names are added automatically.')),
        h('div', { class: 'sect' }, 'About'),
        h('div', { style: { padding: '0 16px 24px' }, class: 't-small muted' }, 'HyPen 0.1. Your books stay on this device.'))));
  }
  return { el: root, show: draw };
}
