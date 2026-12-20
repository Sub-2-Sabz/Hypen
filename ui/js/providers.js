// AI providers: presets for the settings screen, and live model lists.
// Presets are only starting points. "Load models" asks the provider what your key can use,
// so the list never goes stale.
import { httpGetJson } from './bridge.js';

/** kind: which request format the Rust core builds. */
export const PRESETS = {
  openai: { label: 'OpenAI', kind: 'openai', base: '', models: ['gpt-6.3-astra', 'gpt-6-luna', 'gpt-5.5', 'gpt-5-mini', 'gpt-4o', 'gpt-4o-mini'] },
  anthropic: { label: 'Anthropic Claude', kind: 'anthropic', base: '', models: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] },
  gemini: { label: 'Google Gemini', kind: 'gemini', base: '', models: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-pro-preview', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'] },
  openrouter: { label: 'OpenRouter (many models, free ones too)', kind: 'openai', base: 'https://openrouter.ai/api/v1', models: ['openrouter/auto', 'deepseek/deepseek-chat', 'meta-llama/llama-3.3-70b-instruct:free', 'google/gemini-2.5-flash', 'anthropic/claude-sonnet-5-5'] },
  groq: { label: 'Groq (fast, free tier)', kind: 'openai', base: 'https://api.groq.com/openai/v1', models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-120b'] },
  deepseek: { label: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com/v1', models: ['deepseek-chat', 'deepseek-reasoner'] },
  mistral: { label: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1', models: ['mistral-large-latest', 'mistral-small-latest', 'open-mistral-nemo'] },
  xai: { label: 'xAI Grok', kind: 'openai', base: 'https://api.x.ai/v1', models: ['grok-4', 'grok-4-fast'] },
  ollama: { label: 'Ollama on this network (private)', kind: 'openai', base: 'http://localhost:11434/v1', models: ['llama3.2', 'qwen2.5', 'mistral'] },
  custom: { label: 'Other OpenAI-compatible service', kind: 'openai', base: '', models: [] },
};

/** Old settings only had `provider`; map them to a preset. */
export function presetOf(ai) {
  if (ai.preset && PRESETS[ai.preset]) return ai.preset;
  if (ai.provider === 'anthropic' || ai.provider === 'gemini') return ai.provider;
  const b = (ai.base_url || '').toLowerCase();
  const hit = Object.entries(PRESETS).find(([k, p]) => p.base && b.startsWith(p.base.toLowerCase()));
  if (hit) return hit[0];
  return b ? 'custom' : 'openai';
}

export function applyPreset(ai, key) {
  const p = PRESETS[key];
  ai.preset = key;
  ai.provider = p.kind;
  ai.base_url = p.base;
  if (!p.models.includes(ai.model)) ai.model = p.models[0] || '';
}

const sortModels = (ids) => [...new Set(ids)].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
const looksLikeChat = (id) => !/embed|tts|whisper|image|imagen|veo|vision-only|moderation|audio|realtime|transcribe|dall-e|guard|rerank|speech|live|aqa/i.test(id);

/** Ask the provider for the models this key can use. */
export async function listModels(ai) {
  const kind = ai.provider || 'openai';
  if (kind === 'gemini') {
    const out = [];
    let token = '';
    for (let i = 0; i < 4; i++) {
      const j = await httpGetJson(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=100${token ? '&pageToken=' + token : ''}`, { 'x-goog-api-key': ai.key });
      for (const m of j.models || []) if ((m.supportedGenerationMethods || []).includes('generateContent')) out.push(String(m.name).replace(/^models\//, ''));
      token = j.nextPageToken;
      if (!token) break;
    }
    return sortModels(out.filter(looksLikeChat));
  }
  if (kind === 'anthropic') {
    const j = await httpGetJson('https://api.anthropic.com/v1/models?limit=100', { 'x-api-key': ai.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
    return (j.data || []).map(m => m.id);
  }
  const base = (ai.base_url || 'https://api.openai.com/v1').replace(/\/$/, '');
  const j = await httpGetJson(`${base}/models`, ai.key ? { authorization: `Bearer ${ai.key}` } : {});
  const rows = j.data || j.models || [];
  return sortModels(rows.map(m => m.id || m.name).filter(Boolean).filter(looksLikeChat));
}
