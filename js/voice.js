// Voice: speech recognition (push-to-talk and wake word), speech output (browser voices or your own
// voice server) and a live audio level for the core animation.
import { hud } from './hud.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = !!SR;

let rec = null, mode = null;            // mode: 'command' | 'wake'
let onCommand = () => {}, onState = () => {}, getSettingsFn = () => ({});
let micStream = null, analyser = null, levelTimer = 0;
let speaking = false, audioEl = null, speakQueue = [], speakGen = 0;

export function initVoice({ command, state, settings }) { onCommand = command; onState = state; getSettingsFn = settings; }

// ---------- audio level (for the reactor) ----------
async function startLevel() {
  if (analyser) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(micStream);
    analyser = ctx.createAnalyser(); analyser.fftSize = 512; src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const tick = () => {
      if (!analyser) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
      if (!speaking) hud.level = Math.min(1, Math.sqrt(sum / buf.length) * 6);
      levelTimer = requestAnimationFrame(tick);
    };
    tick();
  } catch { /* no mic permission: the core just won't react */ }
}
function stopLevel() {
  cancelAnimationFrame(levelTimer); analyser = null;
  micStream?.getTracks().forEach(t => t.stop()); micStream = null; hud.level = 0;
}

// ---------- recognition ----------
function makeRec() {
  const r = new SR();
  r.lang = navigator.language || 'en-US';
  r.interimResults = true; r.continuous = true;
  return r;
}

export function listenOnce() {
  if (!SR) return false;
  stopRec();
  mode = 'command'; rec = makeRec(); rec.continuous = false;
  let finalText = '';
  rec.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      e.results[i].isFinal ? finalText += t : interim += t;
    }
    onState('listening', (finalText + interim).trim());
  };
  rec.onerror = e => onState('error', e.error);
  rec.onend = () => {
    stopLevel(); rec = null; mode = null;
    if (finalText.trim()) onCommand(finalText.trim()); else onState('idle');
    resumeWake();
  };
  try { rec.start(); startLevel(); onState('listening', ''); } catch { return false; }
  return true;
}

export function startWake() {
  const s = getSettingsFn();
  if (!SR || !s.wakeOn || speaking || mode) return;
  const wake = (s.wakeWord || `hey ${s.name}`).toLowerCase().trim();
  const name = (s.name || '').toLowerCase();
  mode = 'wake'; rec = makeRec();
  rec.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (!e.results[i].isFinal) continue;
      const t = e.results[i][0].transcript.toLowerCase().trim();
      let idx = t.indexOf(wake), len = wake.length;
      if (idx < 0 && name && t.startsWith(name)) { idx = 0; len = name.length; }
      if (idx >= 0) {
        const rest = t.slice(idx + len).replace(/^[\s,.!?]+/, '').trim();
        stopRec();
        if (rest.length > 2) onCommand(rest); else listenOnce();
        return;
      }
    }
  };
  rec.onerror = e => { if (e.error === 'not-allowed') { mode = null; onState('error', 'microphone blocked'); } };
  rec.onend = () => { if (mode === 'wake') { mode = null; rec = null; setTimeout(resumeWake, 400); } };
  try { rec.start(); } catch { mode = null; }
}
function resumeWake() { if (!speaking && !mode) startWake(); }

export function stopRec() {
  const r = rec; mode = null; rec = null;
  try { r?.abort(); } catch { /* already stopped */ }
}
export function listening() { return mode === 'command'; }

// ---------- speech output ----------
export function voices() { return speechSynthesis.getVoices(); }

function sentences(text) {
  const clean = text.replace(/```[\s\S]*?```/g, ' (code shown on screen) ').replace(/[*_#`>|]/g, '').replace(/\[\[.*?\]\]/g, '')
    .replace(/https?:\/\/\S+/g, 'link').replace(/\s+/g, ' ').trim();
  const parts = clean.match(/[^.!?;:]+[.!?;:]*/g) || [];
  const out = []; let cur = '';
  for (const p of parts) { if ((cur + p).length > 180 && cur) { out.push(cur.trim()); cur = ''; } cur += p; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function stopSpeaking() {
  speakGen++; speakQueue = []; speechSynthesis.cancel();
  if (audioEl) { audioEl.pause(); audioEl = null; }
  if (speaking) { speaking = false; hud.level = 0; onState('idle'); resumeWake(); }
}

export function speak(text) {
  const s = getSettingsFn();
  if (!s.speak || !text.trim()) return;
  stopSpeaking();
  stopRec();                          // don't let the assistant hear itself
  const gen = ++speakGen;
  speakQueue = sentences(text);
  speaking = true; onState('speaking');
  const next = () => {
    if (gen !== speakGen) return;
    const part = speakQueue.shift();
    if (!part) { speaking = false; hud.level = 0; onState('idle'); resumeWake(); return; }
    if (s.ttsUrl) speakServer(s, part, next, gen); else speakBrowser(s, part, next, gen);
  };
  next();
}

function speakBrowser(s, text, done, gen) {
  const u = new SpeechSynthesisUtterance(text);
  const v = voices().find(v => v.name === s.voice); if (v) u.voice = v;
  u.rate = Number(s.rate) || 1; u.pitch = Number(s.pitch) || 1;
  let t = 0; const wob = () => { if (gen === speakGen && speaking) { hud.level = .35 + .35 * Math.abs(Math.sin(t += .35)); requestAnimationFrame(wob); } };
  u.onstart = wob; u.onend = done; u.onerror = done;
  speechSynthesis.speak(u);
}

async function speakServer(s, text, done, gen) {
  try {
    const r = await fetch(s.ttsUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!r.ok) throw new Error(r.status);
    const url = URL.createObjectURL(await r.blob());
    if (gen !== speakGen) return;
    audioEl = new Audio(url);
    // Real level from the audio itself.
    try {
      const ctx = new AudioContext(), src = ctx.createMediaElementSource(audioEl), an = ctx.createAnalyser();
      an.fftSize = 256; src.connect(an); an.connect(ctx.destination);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => { if (audioEl && !audioEl.paused) { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); hud.level = Math.min(1, m / 64); requestAnimationFrame(tick); } };
      audioEl.onplay = tick;
    } catch { /* level stays flat */ }
    audioEl.onended = () => { URL.revokeObjectURL(url); done(); };
    audioEl.onerror = done;
    await audioEl.play();
  } catch {
    speakBrowser(s, text, done, gen);  // fall back to the browser's voice
  }
}
