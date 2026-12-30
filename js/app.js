// MIYA main: boot, conversation loop, commands, camera scan, settings.
import { hud, startHud, drawReticle } from './hud.js';
import { PROVIDERS, loadConfig, getSettings, saveSettings, getMemory, forgetMemory, clearMemory, getHistory, saveHistory, clearHistory } from './store.js';
import { chat, listModels } from './providers.js';
import { initVoice, listenOnce, startWake, stopRec, speak, stopSpeaking, voices, canListen, listening } from './voice.js';
import { actionGuide, parseActions, hidePartial, runAction, addTimer, parseDuration, weather, diagnostics } from './tools.js';
import { md, panel } from './ui.js';

const $ = id => document.getElementById(id);
let S;                       // settings
let history = [];            // [{role, content, image?}]
let busy = false, abortCtl = null;

// ---------- small UI helpers ----------
function setState(state, detail) {
  if (document.body.classList.contains('red') && state === 'idle') state = 'alert';
  hud.state = state === 'error' ? 'idle' : state;
  const label = { idle: 'STANDBY', listening: 'LISTENING', thinking: 'PROCESSING', speaking: 'TRANSMITTING', alert: 'RED ALERT', error: 'STANDBY' }[state] || 'STANDBY';
  $('coreState').textContent = label;
  $('coreHint').textContent = state === 'listening' ? (detail || '…') : state === 'error' ? `voice: ${detail}` :
    state === 'idle' || state === 'alert' ? (S.wakeOn && canListen ? `Say "${S.wakeWord}" or tap the core` : 'Tap the core to talk') : '';
  $('btnMic').classList.toggle('on', state === 'listening');
}

function logMsg(role, text, cls = '') {
  const el = document.createElement('div');
  el.className = `msg ${role === 'assistant' ? 'ai' : role === 'user' ? 'me' : ''} ${cls}`.trim();
  if (role === 'user' || role === 'assistant') {
    const who = document.createElement('span'); who.className = 'who';
    who.textContent = role === 'user' ? (S.user || 'YOU').toUpperCase() : S.name.toUpperCase();
    el.append(who);
  }
  const body = document.createElement('div'); body.innerHTML = md(text); el.append(body);
  $('log').append(el); $('log').scrollTop = $('log').scrollHeight;
  return body;
}
const sys = (t, cls = 'sys') => logMsg('system', t, cls);

function applyLook() {
  document.documentElement.style.setProperty('--acc', S.accent);
  document.documentElement.style.setProperty('--line', hexA(S.accent, .22));
  hud.accent = S.accent;
  $('brandName').textContent = S.name.toUpperCase();
  $('bootLogo').textContent = S.name.toUpperCase();
  document.title = S.name;
  $('input').placeholder = `Ask ${S.name}, or type /help`;
  const p = PROVIDERS[S.provider];
  $('modelTag').textContent = (S.model || p?.model) ? `${p ? p.label : 'custom'} · ${S.model || p.model}`.toUpperCase() : 'NO MODEL · OPEN SETTINGS';
}
function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }

// ---------- system prompt ----------
function systemPrompt() {
  const now = new Date();
  const mem = getMemory();
  return [
    S.persona.replaceAll('{name}', S.name).replaceAll('{user}', S.user || 'the user'),
    `Current date and time: ${now.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone}).`,
    S.user ? `The user's name is ${S.user}.` : '',
    mem.length ? `Things you remember about the user:\n- ${mem.join('\n- ')}` : '',
    actionGuide(),
    'Your replies may be spoken aloud: prefer short sentences. Use markdown only when showing lists, tables or code.',
  ].filter(Boolean).join('\n\n');
}

// ---------- conversation ----------
async function ask(text, { image } = {}) {
  text = text.trim();
  if (!text && !image) return;
  if (text.startsWith('/')) return command(text);
  stopSpeaking();
  if (busy) abortCtl?.abort();
  logMsg('user', text + (image ? '\n\n*(camera image attached)*' : ''));
  history.push({ role: 'user', content: text, image });
  await respond(!!image);
}

async function respond(vision, depth = 0) {
  busy = true; abortCtl = new AbortController();
  setState('thinking');
  const body = logMsg('assistant', ''); body.classList.add('cursor');
  let raw = '';
  try {
    // Only the newest image is sent; older turns go as text.
    const msgs = history.slice(-24).map((m, i, arr) => ({ role: m.role, content: m.content, image: i === arr.length - 1 ? m.image : undefined }));
    raw = await chat(S, systemPrompt(), msgs, tok => {
      raw += tok;
      body.innerHTML = md(hidePartial(raw));
      $('log').scrollTop = $('log').scrollHeight;
    }, abortCtl.signal, { vision });
  } catch (e) {
    body.classList.remove('cursor');
    if (e.name === 'AbortError') { body.parentElement.remove(); busy = false; return; }
    body.parentElement.classList.add('err');
    body.innerHTML = md(`Link failure: ${e.message}\n\nCheck Settings → Model. Local servers must allow this site's origin (see README).`);
    busy = false; setState('idle'); return;
  }
  body.classList.remove('cursor');
  const { visible, actions } = parseActions(raw);
  body.innerHTML = md(visible || (actions.length ? '…' : '(no reply)'));
  history.push({ role: 'assistant', content: raw });
  saveHistory(history);
  if (visible) speak(visible); else if (!actions.length) setState('idle');

  // Run actions; those that return data go back to the model for a follow-up (max 3 rounds).
  const results = [];
  for (const a of actions) {
    const r = await runAction(a, ctx);
    if (r) results.push({ a, r });
  }
  busy = false;
  if (actions.length) systems();
  if (!visible && !results.length) setState('idle');
  if (results.length && depth < 3) {
    const img = results.find(x => x.r.image)?.r.image;
    const content = 'ACTION RESULT\n' + results.map(x => `${x.a.name}: ${x.r.data}`).join('\n\n');
    history.push({ role: 'user', content, image: img });
    await respond(!!img, depth + 1);
  }
}

// ---------- capability context for tools.js ----------
const ctx = {
  log: (t, cls) => sys(t, cls),
  say: t => speak(t),
  setAccent: hex => { S.accent = hex; saveSettings(S); applyLook(); },
  timerDone: label => {
    sys(`⏰ Timer finished: ${label}`);
    hud.pulseAt = performance.now() / 1000;
    speak(`${label} timer complete.`);
    if ('Notification' in window && Notification.permission === 'granted') new Notification(`${S.name}: timer finished`, { body: label, icon: 'icons/icon-192.png' });
  },
  runProtocol: name => runProtocol(name),
  scan: q => scan(q),
};

async function runProtocol(name) {
  const p = (S.protocols || []).find(x => x.name.toLowerCase() === String(name).toLowerCase().trim());
  if (!p) { sys(`No protocol called "${name}". Add one in Settings → Protocols.`, 'err'); return; }
  sys(`▶ Protocol ${p.name.toUpperCase()} engaged`);
  for (const step of p.steps) {
    await ask(step);
    while (busy) await new Promise(r => setTimeout(r, 300));
  }
}

// ---------- target scan (camera) ----------
async function scan(question = '') {
  const wrap = $('scanWrap'), video = $('cam'), ret = $('reticle');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); }
  catch { sys('Camera unavailable or blocked.', 'err'); return null; }
  video.srcObject = stream; wrap.hidden = false; await video.play();
  setState('thinking');
  const t0 = performance.now(), dur = 1800;
  await new Promise(done => {
    const f = now => {
      const p = Math.min(1, (now - t0) / dur);
      drawReticle(ret, (now - t0) / 1000, p, p < 1 ? 'ACQUIRING TARGET' : 'TARGET LOCKED');
      p < 1 ? requestAnimationFrame(f) : setTimeout(done, 350);
    };
    requestAnimationFrame(f);
  });
  const c = document.createElement('canvas'), k = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
  c.width = video.videoWidth * k; c.height = video.videoHeight * k;
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  stream.getTracks().forEach(t => t.stop()); wrap.hidden = true;
  const url = c.toDataURL('image/jpeg', .82);
  logMsg('system', `![scan](${url})`).innerHTML = `<img alt="scan" src="${url}">`;
  return url;
}

// ---------- slash commands ----------
async function command(line) {
  const [cmd, ...rest] = line.slice(1).split(' '); const arg = rest.join(' ').trim();
  logMsg('user', line);
  switch (cmd.toLowerCase()) {
    case 'help': panel('Commands', [
      '`/timer 5m tea` countdown', '`/weather [place]` weather', '`/scan [question]` camera target scan',
      '`/diag` self-diagnostic', '`/alert` red alert on/off', '`/protocol <name>` run a protocol',
      '`/memory` what I remember', '`/clear` clear the chat', '`/settings` configuration',
      '', 'Or just talk. Say "set a 10 minute timer", "what am I looking at?", "red alert"…'].map(x => x ? `- ${x}` : '').join('\n')); break;
    case 'timer': { const s = parseDuration(arg); if (!s) { sys('Usage: /timer 5m label'); break; } const label = arg.replace(/(\d+(\.\d+)?\s*(h|hr|hour|m|min|minute|s|sec|second)s?\s*)+/i, '').trim() || 'timer'; addTimer(s, label, ctx.timerDone); sys(`Timer set: ${label}`); break; }
    case 'weather': try { sys(await weather(arg)); } catch (e) { sys(`Weather failed: ${e.message}`, 'err'); } break;
    case 'scan': { const img = await scan(arg); if (img) { history.push({ role: 'user', content: arg || 'Target scan: describe what you see, briefly.', image: img }); await respond(true); } else setState('idle'); break; }
    case 'diag': sys(await diagnostics()); break;
    case 'alert': { const on = !document.body.classList.contains('red'); document.body.classList.toggle('red', on); setState(on ? 'alert' : 'idle'); sys(on ? 'RED ALERT' : 'Standing down.'); break; }
    case 'protocol': runProtocol(arg); break;
    case 'memory': { const m = getMemory(); panel('Memory', m.length ? m.map(x => `- ${x}`).join('\n') : 'Nothing saved yet. Say "remember that…"'); break; }
    case 'clear': history = []; clearHistory(); $('log').innerHTML = ''; sys('Chat cleared.'); break;
    case 'settings': openSettings(); break;
    default: sys(`Unknown command /${cmd}. Type /help.`, 'err');
  }
}

// ---------- systems card ----------
async function systems() {
  const rows = [];
  const bat = navigator.getBattery ? await navigator.getBattery().catch(() => null) : null;
  if (bat) rows.push(['POWER', `${Math.round(bat.level * 100)}%${bat.charging ? ' ⚡' : ''}`, Math.round(bat.level * 100)]);
  rows.push(['NETWORK', navigator.onLine ? 'ONLINE' : 'OFFLINE']);
  rows.push(['VOICE', canListen ? (S.wakeOn ? 'WAKE WORD' : 'READY') : 'TEXT ONLY']);
  rows.push(['MEMORY', `${getMemory().length} FACTS`]);
  rows.push(['MODEL', S.model || PROVIDERS[S.provider]?.model ? 'LINKED' : 'NOT SET']);
  $('sysRows').innerHTML = rows.map(([k, v, m]) => `<div class="kv"><span>${k}</span><span>${md(String(v))}<i></i></span></div>${m != null ? `<div class="meter"><b style="width:${m}%"></b></div>` : ''}`).join('');
}

// ---------- settings ----------
function openSettings() {
  const sel = $('sProvider'); sel.innerHTML = '';
  for (const [k, p] of Object.entries(PROVIDERS)) sel.add(new Option(p.label, k, false, k === S.provider));
  $('sBase').value = S.base; $('sKey').value = S.key; $('sModel').value = S.model; $('sVision').value = S.vision; $('sTemp').value = S.temp;
  $('sName').value = S.name; $('sWake').value = S.wakeWord; $('sPersona').value = S.persona; $('sUser').value = S.user; $('sBoot').checked = S.bootSequence;
  $('sSpeak').checked = S.speak; $('sRate').value = S.rate; $('sPitch').value = S.pitch; $('sTtsUrl').value = S.ttsUrl; $('sWakeOn').checked = S.wakeOn;
  $('sWakeOn').disabled = !canListen;
  const vs = $('sVoice'); vs.innerHTML = ''; vs.add(new Option('System default', ''));
  for (const v of voices()) vs.add(new Option(`${v.name} (${v.lang})`, v.name, false, v.name === S.voice));
  const sw = $('swatches'); sw.innerHTML = '';
  for (const c of S.accents) { const b = document.createElement('button'); b.type = 'button'; b.className = 'sw' + (c === S.accent ? ' on' : ''); b.style.background = c; b.dataset.c = c; b.onclick = () => { sw.querySelectorAll('.sw').forEach(x => x.classList.remove('on')); b.classList.add('on'); }; sw.append(b); }
  renderProtocols(); renderMemory();
  $('testOut').textContent = '';
  $('settings').showModal();
}
function readSettings() {
  const n = { ...S };
  n.provider = $('sProvider').value; n.base = $('sBase').value.trim(); n.key = $('sKey').value.trim(); n.model = $('sModel').value.trim(); n.vision = $('sVision').value.trim();
  n.temp = Number($('sTemp').value) || 0.7;
  n.name = $('sName').value.trim() || 'MIYA'; n.wakeWord = $('sWake').value.trim().toLowerCase() || `hey ${n.name.toLowerCase()}`;
  n.persona = $('sPersona').value.trim() || S.persona; n.user = $('sUser').value.trim(); n.bootSequence = $('sBoot').checked;
  n.speak = $('sSpeak').checked; n.voice = $('sVoice').value; n.rate = Number($('sRate').value); n.pitch = Number($('sPitch').value);
  n.ttsUrl = $('sTtsUrl').value.trim(); n.wakeOn = $('sWakeOn').checked;
  n.accent = $('swatches').querySelector('.sw.on')?.dataset.c || S.accent;
  n.protocols = [...document.querySelectorAll('.proto')].map(p => ({ name: p.querySelector('input').value.trim(), steps: p.querySelector('textarea').value.split('\n').map(x => x.trim()).filter(Boolean) })).filter(p => p.name && p.steps.length);
  return n;
}
function renderProtocols() {
  const host = $('protoList'); host.innerHTML = '';
  for (const p of S.protocols || []) addProtoEl(p);
}
function addProtoEl(p = { name: '', steps: [] }) {
  const d = document.createElement('div'); d.className = 'proto';
  const i = document.createElement('input'); i.placeholder = 'protocol name'; i.value = p.name;
  const t = document.createElement('textarea'); t.rows = 3; t.placeholder = 'One command or question per line'; t.value = p.steps.join('\n');
  const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Delete'; x.className = 'ghost'; x.onclick = () => d.remove();
  d.append(i, t, x); $('protoList').append(d);
}
function renderMemory() {
  const m = getMemory(), host = $('memList'); host.innerHTML = m.length ? '' : 'Nothing saved yet.';
  m.forEach((f, i) => { const r = document.createElement('div'); r.className = 'row'; const s = document.createElement('span'); s.textContent = f; s.style.flex = '1';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ghost'; b.textContent = '✕'; b.onclick = () => { forgetMemory(i); renderMemory(); }; r.append(s, b); host.append(r); });
}

function wireSettings() {
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach(t => t.hidden = t.dataset.tab !== b.dataset.tab);
  });
  $('sProvider').onchange = () => { const p = PROVIDERS[$('sProvider').value]; $('sBase').value = p.base; if (p.model) $('sModel').value = p.model; $('sKey').placeholder = p.key ? 'Required · stored only in this browser' : 'Not needed for local servers'; };
  $('btnModels').onclick = async () => {
    const t = readSettings(); $('testOut').textContent = 'Listing…';
    try { const ms = await listModels(t); $('modelList').innerHTML = ''; ms.slice(0, 300).forEach(m => $('modelList').append(new Option(m, m))); $('testOut').textContent = `${ms.length} models found: pick one in the Model box.`; if (!$('sModel').value && ms[0]) $('sModel').value = ms[0]; }
    catch (e) { $('testOut').textContent = `Failed: ${e.message}`; }
  };
  $('btnTest').onclick = async () => {
    const t = readSettings(); $('testOut').textContent = 'Testing…';
    try { const r = await chat(t, 'Reply with one short sentence.', [{ role: 'user', content: 'Say: link established.' }], () => {}, undefined); $('testOut').textContent = `✓ ${r.slice(0, 120)}`; }
    catch (e) { $('testOut').textContent = `✕ ${e.message}`; }
  };
  $('btnVoiceTest').onclick = () => { const t = readSettings(); const old = S; S = t; speak(`Voice systems online. This is ${t.name}.`); S = old; };
  $('btnAddProto').onclick = () => addProtoEl();
  $('btnClearMem').onclick = () => { clearMemory(); renderMemory(); };
  $('btnClearLog').onclick = () => { history = []; clearHistory(); $('log').innerHTML = ''; };
  $('btnExport').onclick = () => {
    const { key, ...safe } = readSettings();
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...safe, memory: getMemory() }, null, 2)], { type: 'application/json' }));
    a.download = `${safe.name.toLowerCase()}-settings.json`; a.click();
  };
  $('fImport').onchange = async e => {
    try { const j = JSON.parse(await e.target.files[0].text()); delete j.key; const mem = j.memory; delete j.memory;
      S = { ...S, ...j }; saveSettings(S); if (Array.isArray(mem)) localStorage.setItem('miya.memory', JSON.stringify(mem.slice(0, 60))); openSettings(); applyLook(); }
    catch { alert('That file is not a MIYA settings export.'); }
  };
  $('setForm').onsubmit = e => {
    if (e.submitter?.value === 'save') { S = readSettings(); saveSettings(S); applyLook(); systems(); stopRec(); startWake(); }
  };
}

// ---------- boot ----------
async function boot() {
  const el = $('boot');
  if (!S.bootSequence || sessionStorage.getItem('miya.booted')) { el.classList.add('done'); return; }
  const lines = [
    ['Initialising core matrix', 'OK'], ['Calibrating holographic display', 'OK'], ['Loading personality engine', S.name.toUpperCase()],
    ['Neural link', S.model ? 'LINKED' : 'AWAITING MODEL'], ['Voice systems', canListen ? 'ONLINE' : 'TEXT MODE'],
    ['Memory banks', `${getMemory().length} RECORDS`], ['Security', 'LOCAL ONLY'], ['All systems', 'NOMINAL'],
  ];
  const log = $('bootLog'), bar = $('bootBar');
  for (let i = 0; i < lines.length; i++) {
    const [a, b] = lines[i];
    log.innerHTML += `&gt; ${a.padEnd(34, '.')} <b>${b}</b>\n`;
    bar.style.width = `${(i + 1) / lines.length * 100}%`;
    await new Promise(r => setTimeout(r, 170 + Math.random() * 160));
  }
  await new Promise(r => setTimeout(r, 400));
  el.classList.add('done');
  sessionStorage.setItem('miya.booted', '1');
}

// ---------- start ----------
async function main() {
  await loadConfig();
  S = getSettings();
  applyLook();
  startHud($('bg'), $('core'));
  await boot();

  history = getHistory();
  for (const m of history.slice(-12)) logMsg(m.role, m.role === 'assistant' ? parseActions(m.content).visible : m.content.startsWith('ACTION RESULT') ? '*(action result)*' : m.content);
  const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  if (!history.length) logMsg('assistant', `${greet}${S.user ? ', ' + S.user : ''}. ${S.name} online. ${(S.model || PROVIDERS[S.provider]?.model) ? 'How can I help?' : 'Open **Settings ⚙** and connect a model to begin.'}`);

  initVoice({ command: t => ask(t), state: (st, d) => { if (st === 'listening' || st === 'error' || !busy) setState(st, d); }, settings: () => S });
  wireSettings();
  setState('idle');
  systems(); setInterval(systems, 30000);
  setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }, 1000);

  $('ask').onsubmit = e => { e.preventDefault(); const t = $('input').value; $('input').value = ''; ask(t); };
  $('btnSend').onclick = () => $('ask').requestSubmit();
  const talk = () => { if (listening()) { stopRec(); setState('idle'); return; } stopSpeaking(); if (!listenOnce()) sys('Voice input needs Chrome, Edge or Safari, and microphone permission.', 'err'); };
  $('btnMic').onclick = talk;
  $('core').onclick = () => { hud.pulseAt = performance.now() / 1000; busy ? (abortCtl?.abort(), stopSpeaking(), setState('idle')) : talk(); };
  $('btnScan').onclick = () => command('/scan');
  $('btnSettings').onclick = openSettings;
  $('cardEnv').onclick = () => weather().catch(e => sys(`Weather: ${e.message}`, 'err'));
  addEventListener('keydown', e => {
    if (e.code === 'Space' && document.activeElement === document.body) { e.preventDefault(); talk(); }
    if (e.key === 'Escape') { stopSpeaking(); abortCtl?.abort(); }
  });
  speechSynthesis.onvoiceschanged = () => {};
  startWake();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
main();
