// Settings, memory and chat history, all in this browser's localStorage.
const K = { set: 'miya.settings', mem: 'miya.memory', log: 'miya.history' };

export const PROVIDERS = {
  openai:     { label: 'OpenAI',                 kind: 'openai',    base: 'https://api.openai.com/v1',        key: true,  model: '' },
  anthropic:  { label: 'Anthropic (Claude)',     kind: 'anthropic', base: 'https://api.anthropic.com/v1',     key: true,  model: 'claude-sonnet-5-5' },
  gemini:     { label: 'Google Gemini',          kind: 'gemini',    base: 'https://generativelanguage.googleapis.com/v1beta', key: true, model: '' },
  openrouter: { label: 'OpenRouter',             kind: 'openai',    base: 'https://openrouter.ai/api/v1',     key: true,  model: '' },
  groq:       { label: 'Groq',                   kind: 'openai',    base: 'https://api.groq.com/openai/v1',   key: true,  model: '' },
  ollama:     { label: 'Ollama (local)',         kind: 'openai',    base: 'http://localhost:11434/v1',        key: false, model: 'llama3.2' },
  lmstudio:   { label: 'LM Studio (local)',      kind: 'openai',    base: 'http://localhost:1234/v1',         key: false, model: '' },
  llamacpp:   { label: 'llama.cpp server (local)', kind: 'openai',  base: 'http://localhost:8080/v1',         key: false, model: '' },
  custom:     { label: 'Custom (OpenAI-compatible)', kind: 'openai', base: '',                                key: false, model: '' },
};

let defaults = {
  name: 'MIYA', wakeWord: 'hey miya', accent: '#7fe9ff', user: '',
  persona: 'You are {name}, a calm, witty and very capable AI assistant with the style of a starship computer. Keep answers short and spoken-friendly unless asked for detail.',
  provider: 'openai', base: PROVIDERS.openai.base, key: '', model: '', vision: '', temp: 0.7,
  speak: true, voice: '', rate: 1, pitch: 1, ttsUrl: '', wakeOn: false, bootSequence: true,
  accents: ['#7fe9ff', '#7dffb2', '#ffb84d', '#c49bff', '#ff7ad9', '#ff5c78'], protocols: [],
};

export async function loadConfig() {
  try {
    const r = await fetch('miya.config.json', { cache: 'no-cache' });
    if (r.ok) {
      const c = await r.json(); delete c._readme;
      defaults = { ...defaults, ...c };
      if (c.provider && PROVIDERS[c.provider] && !c.base) defaults.base = PROVIDERS[c.provider].base;
    }
  } catch { /* offline first run: built-in defaults */ }
}

export function getSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(K.set) || '{}'); } catch { s = {}; }
  return { ...defaults, ...s };
}
export function saveSettings(s) { localStorage.setItem(K.set, JSON.stringify(s)); }

export function getMemory() { try { return JSON.parse(localStorage.getItem(K.mem) || '[]'); } catch { return []; } }
export function addMemory(fact) {
  const m = getMemory(); const f = String(fact).trim().slice(0, 300);
  if (f && !m.includes(f)) { m.push(f); while (m.length > 60) m.shift(); localStorage.setItem(K.mem, JSON.stringify(m)); }
}
export function forgetMemory(i) { const m = getMemory(); m.splice(i, 1); localStorage.setItem(K.mem, JSON.stringify(m)); }
export function clearMemory() { localStorage.removeItem(K.mem); }

export function getHistory() { try { return JSON.parse(localStorage.getItem(K.log) || '[]'); } catch { return []; } }
export function saveHistory(h) {
  // Keep it small, and never store images.
  const slim = h.slice(-40).map(m => ({ role: m.role, content: typeof m.content === 'string' ? m.content : (m.text || '') }));
  localStorage.setItem(K.log, JSON.stringify(slim));
}
export function clearHistory() { localStorage.removeItem(K.log); }
