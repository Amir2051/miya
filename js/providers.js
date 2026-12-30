// One streaming chat interface for every provider.
// messages: [{role: 'user'|'assistant', content: string, image?: dataURL}]; system: string.
// onToken(text) gets each piece as it arrives; returns the full reply.
import { PROVIDERS } from './store.js';

async function* sse(resp) {
  const reader = resp.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (line.startsWith('data:')) yield line.slice(5).trim();
    }
  }
  if (buf.trim().startsWith('data:')) yield buf.trim().slice(5).trim();
}

async function fail(resp) {
  let t = ''; try { t = await resp.text(); } catch { /* ignore */ }
  let msg = t; try { const j = JSON.parse(t); msg = j.error?.message || j.error || j.message || t; } catch { /* plain text */ }
  throw new Error(`${resp.status} ${resp.statusText}: ${String(msg).slice(0, 300)}`);
}

const trimBase = b => (b || '').replace(/\/+$/, '');

function openaiMessages(system, messages) {
  return [{ role: 'system', content: system }, ...messages.map(m => m.image
    ? { role: m.role, content: [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: m.image } }] }
    : { role: m.role, content: m.content })];
}

async function chatOpenAI(s, system, messages, onToken, signal, model) {
  const headers = { 'Content-Type': 'application/json' };
  if (s.key) headers.Authorization = `Bearer ${s.key}`;
  if (s.provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = s.name; }
  const send = withTemp => fetch(`${trimBase(s.base)}/chat/completions`, {
    method: 'POST', headers, signal,
    body: JSON.stringify({ model, messages: openaiMessages(system, messages), stream: true, ...(withTemp ? { temperature: Number(s.temp) } : {}) }),
  });
  let resp = await send(true);
  // Some reasoning models only accept their default temperature: retry without it.
  if (resp.status === 400) {
    const t = await resp.clone().text();
    if (/temperature/i.test(t)) resp = await send(false);
  }
  if (!resp.ok) await fail(resp);
  let full = '';
  for await (const data of sse(resp)) {
    if (data === '[DONE]') break;
    try {
      const j = JSON.parse(data), d = j.choices?.[0]?.delta?.content ?? '';
      if (d) { full += d; onToken(d); }
    } catch { /* keep-alive lines */ }
  }
  return full;
}

async function chatAnthropic(s, system, messages, onToken, signal, model) {
  const body = {
    model, system, max_tokens: 2048, stream: true, temperature: Math.min(1, Number(s.temp)),
    messages: messages.map(m => {
      if (!m.image) return { role: m.role, content: m.content };
      const [, mime, b64] = m.image.match(/^data:([^;]+);base64,(.*)$/) || [];
      return { role: m.role, content: [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }, { type: 'text', text: m.content }] };
    }),
  };
  const resp = await fetch(`${trimBase(s.base)}/messages`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-api-key': s.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify(body),
  });
  if (!resp.ok) await fail(resp);
  let full = '';
  for await (const data of sse(resp)) {
    try {
      const j = JSON.parse(data);
      if (j.type === 'content_block_delta' && j.delta?.text) { full += j.delta.text; onToken(j.delta.text); }
      if (j.type === 'error') throw new Error(j.error?.message || 'stream error');
    } catch (e) { if (e.message && !e.message.includes('JSON')) throw e; }
  }
  return full;
}

async function chatGemini(s, system, messages, onToken, signal, model) {
  const contents = messages.map(m => {
    const parts = [{ text: m.content }];
    if (m.image) { const [, mime, b64] = m.image.match(/^data:([^;]+);base64,(.*)$/) || []; parts.unshift({ inline_data: { mime_type: mime, data: b64 } }); }
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
  const resp = await fetch(`${trimBase(s.base)}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig: { temperature: Number(s.temp) } }),
  });
  if (!resp.ok) await fail(resp);
  let full = '';
  for await (const data of sse(resp)) {
    try {
      const j = JSON.parse(data), d = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
      if (d) { full += d; onToken(d); }
    } catch { /* ignore */ }
  }
  return full;
}

export function kindOf(s) { return (PROVIDERS[s.provider] || PROVIDERS.custom).kind; }

export async function chat(s, system, messages, onToken, signal, { vision = false } = {}) {
  const model = (vision && s.vision) || s.model || (PROVIDERS[s.provider] || {}).model;
  if (!model) throw new Error('No model set. Open Settings → Model.');
  if (!s.base) throw new Error('No base URL set. Open Settings → Model.');
  const k = kindOf(s);
  if (k === 'anthropic') return chatAnthropic(s, system, messages, onToken, signal, model);
  if (k === 'gemini') return chatGemini(s, system, messages, onToken, signal, model);
  return chatOpenAI(s, system, messages, onToken, signal, model);
}

export async function listModels(s) {
  const k = kindOf(s), b = trimBase(s.base);
  if (k === 'anthropic') {
    const r = await fetch(`${b}/models`, { headers: { 'x-api-key': s.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
    if (!r.ok) await fail(r); return (await r.json()).data.map(m => m.id);
  }
  if (k === 'gemini') {
    const r = await fetch(`${b}/models`, { headers: { 'x-goog-api-key': s.key } });
    if (!r.ok) await fail(r); return (await r.json()).models.map(m => m.name.replace(/^models\//, ''));
  }
  const r = await fetch(`${b}/models`, { headers: s.key ? { Authorization: `Bearer ${s.key}` } : {} });
  if (!r.ok) await fail(r);
  const j = await r.json(); return (j.data || j.models || []).map(m => m.id || m.name);
}
