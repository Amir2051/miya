// The animated HUD: hex-grid background with drifting particles, and the arc-reactor core.
// Core states: idle, listening, thinking, speaking, alert. `level` (0..1) is the live audio level.

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const hud = {
  state: 'idle',
  level: 0,
  accent: '#7fe9ff',
  amber: '#ffb84d',
  red: '#ff5c78',
  pulseAt: -10,
};

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
function mixHex(a, b, p) {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const c = [16, 8, 0].map(s => Math.round((x >> s & 255) * (1 - p) + (y >> s & 255) * p));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

function fit(cv) {
  const r = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); return [g, w, h];
}

// ---------- background ----------
let dots = [], hexes = [], bgW = 0, bgH = 0;
function buildBg(w, h) {
  bgW = w; bgH = h; hexes = []; dots = [];
  const s = 34, hw = s * Math.sqrt(3);
  for (let y = -s, row = 0; y < h + s; y += s * 1.5, row++)
    for (let x = row % 2 ? hw / 2 : 0; x < w + hw; x += hw) hexes.push([x, y]);
  for (let i = 0; i < 70; i++) dots.push({ x: Math.random() * w, y: Math.random() * h, v: 6 + Math.random() * 18, r: .8 + Math.random() * 1.8, p: Math.random() * 6 });
}
function drawBg(g, w, h, t, cx, cy) {
  if (w !== bgW || h !== bgH) buildBg(w, h);
  g.fillStyle = '#02080e'; g.fillRect(0, 0, w, h);
  const rg = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * .6);
  rg.addColorStop(0, rgba(hud.state === 'alert' ? hud.red : '#28aae6', .18)); rg.addColorStop(1, 'transparent');
  g.fillStyle = rg; g.fillRect(0, 0, w, h);
  const s = 34;
  g.strokeStyle = rgba(hud.accent, .055); g.lineWidth = 1; g.beginPath();
  for (const [x, y] of hexes) for (let k = 0; k < 3; k++) {
    const a1 = Math.PI / 3 * k + Math.PI / 6, a2 = a1 + Math.PI / 3;
    g.moveTo(x + s * Math.cos(a1), y + s * Math.sin(a1)); g.lineTo(x + s * Math.cos(a2), y + s * Math.sin(a2));
  }
  g.stroke();
  g.fillStyle = hud.accent;
  for (const [x, y] of hexes) {
    const wv = Math.sin(Math.hypot(x - cx, y - cy) / 90 - t * 1.4);
    if (wv > .82) { g.globalAlpha = (wv - .82) / .18 * .28; g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
  }
  for (const d of dots) {
    if (!reduce) d.y -= d.v / 60;
    if (d.y < -10) { d.y = h + 10; d.x = Math.random() * w; }
    g.globalAlpha = .25 + .35 * (.5 + .5 * Math.sin(t * 2 + d.p)); g.beginPath(); g.arc(d.x, d.y, d.r, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  const sy = ((t / 7) % 1) * (h + 200) - 100, lg = g.createLinearGradient(0, sy - 60, 0, sy + 60);
  lg.addColorStop(0, 'transparent'); lg.addColorStop(.5, rgba(hud.accent, .06)); lg.addColorStop(1, 'transparent');
  g.fillStyle = lg; g.fillRect(0, sy - 60, w, 120);
}

// ---------- core ----------
function arc(g, cx, cy, r, a0, sweep, lw, col, glow) {
  const s = a0 * Math.PI / 180, e = (a0 + sweep) * Math.PI / 180;
  if (glow) { g.strokeStyle = rgba(col, .16); g.lineWidth = lw * 3.2; g.beginPath(); g.arc(cx, cy, r, s, e); g.stroke(); }
  g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(cx, cy, r, s, e); g.stroke();
}

let spinPhase = 0, lastT = 0, lvl = 0;
function drawCore(g, w, h, t) {
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) * .34;
  const st = hud.state, intro = Math.min(1, t / 1.6), ease = p => 1 - (1 - p) ** 3, I = ease(intro);
  const drawIn = k => ease(Math.max(0, Math.min(1, intro * 1.6 - k)));
  const dt = Math.min(.1, t - lastT); lastT = t;
  const speed = { idle: 1, listening: 1.6, thinking: 4.5, speaking: 2, alert: 3 }[st] || 1;
  spinPhase += dt * speed;
  lvl += ((st === 'listening' || st === 'speaking' ? hud.level : 0) - lvl) * .25;
  const spin = spinPhase;
  const pulse = Math.max(0, 1 - (t - hud.pulseAt) / 1.2);
  const acc = st === 'alert' ? hud.red : st === 'thinking' ? mixHex(hud.accent, hud.amber, .55) : hud.accent;

  g.save(); g.translate(cx, cy); const sc = (.85 + .15 * I) * (1 + lvl * .06 + pulse * .04); g.scale(sc, sc); g.translate(-cx, -cy);

  // a. outer frame + turning brackets
  const ra = R * 1.34;
  arc(g, cx, cy, ra, 0, 360 * drawIn(0), 1, rgba(hud.accent, .28));
  for (let k = 0; k < 4; k++) arc(g, cx, cy, ra + 7, spin * 8 + k * 90, 28 * drawIn(0), 3, acc, true);
  g.fillStyle = acc;
  for (let k = 0; k < 4; k++) {
    const a = (spin * 8 + k * 90 + 14) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), x = cx + (ra + 20) * ux, y = cy + (ra + 20) * uy, s = 6;
    g.beginPath(); g.moveTo(x - ux * s, y - uy * s); g.lineTo(x + ux * s - uy * s, y + uy * s + ux * s); g.lineTo(x + ux * s + uy * s, y + uy * s - ux * s); g.fill();
  }

  // b. tick ring with sweeping second marker
  const rb = R * 1.22, now = new Date(), sec = now.getSeconds() + now.getMilliseconds() / 1000, secA = sec * 6 - 90;
  const ticks = Math.floor(120 * drawIn(.15));
  for (let k = 0; k < ticks; k++) {
    const a = k * 3 - 90; let diff = (secA - a) % 360; if (diff < 0) diff += 360;
    const lit = diff < 60 ? 1 - diff / 60 : 0, long = k % 10 === 0, r1 = rb - (long ? 14 : 7), rad = a * Math.PI / 180;
    g.strokeStyle = lit > 0 ? mixHex('#1d4a5c', acc, lit) : rgba(hud.accent, long ? .45 : .22); g.lineWidth = long ? 2.2 : 1.3;
    g.beginPath(); g.moveTo(cx + r1 * Math.cos(rad), cy + r1 * Math.sin(rad)); g.lineTo(cx + rb * Math.cos(rad), cy + rb * Math.sin(rad)); g.stroke();
  }
  { const rad = secA * Math.PI / 180, x = cx + (rb + 10) * Math.cos(rad), y = cy + (rb + 10) * Math.sin(rad);
    g.fillStyle = acc; g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.fill(); g.fillStyle = rgba(acc, .25); g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill(); }

  // c. segmented arcs, counter-rotating
  const rc = R * 1.08, segs = [0, 70, 95, 40, 150, 85, 255, 60];
  for (let i = 0; i < segs.length; i += 2) arc(g, cx, cy, rc, -spin * 20 + segs[i], segs[i + 1] * drawIn(.3), 6, rgba(acc, .75), true);
  arc(g, cx, cy, rc - 9, 0, 360 * drawIn(.3), 1, rgba(hud.accent, .18));

  // d. radar sweep + blips
  const rd = R * .93;
  g.save(); g.translate(cx, cy); g.rotate(spin * 70 * Math.PI / 180);
  if (g.createConicGradient) {
    const cg = g.createConicGradient(0, 0, 0);
    cg.addColorStop(0, rgba(acc, .55)); cg.addColorStop(.1, rgba(acc, .08)); cg.addColorStop(.45, 'transparent'); cg.addColorStop(1, 'transparent');
    g.globalAlpha = drawIn(.45); g.strokeStyle = cg; g.lineWidth = R * .12; g.beginPath(); g.arc(0, 0, rd, 0, 7); g.stroke(); g.globalAlpha = 1;
  }
  g.restore();
  for (let k = 0; k < 4; k++) {
    const a = k * 97 + 30; let since = (spin * 70 - a) % 360; if (since < 0) since += 360;
    const f = Math.max(0, 1 - since / 300);
    if (f > 0) { const rad = a * Math.PI / 180, rr = rd + (k % 3 - 1) * R * .035; g.fillStyle = rgba(k === 2 ? hud.amber : acc, .9 * f); g.beginPath(); g.arc(cx + rr * Math.cos(rad), cy + rr * Math.sin(rad), 3, 0, 7); g.fill(); }
  }

  // e. dashed ring
  g.setLineDash([3, 7]); g.lineDashOffset = -spin * 20;
  arc(g, cx, cy, R * .82, 0, 360 * drawIn(.6), 2, rgba(hud.accent, .45)); g.setLineDash([]);

  // f. seconds arc
  arc(g, cx, cy, R * .76, -90, sec / 60 * 360 * drawIn(.7), 3, acc, true);

  // g. audio ring: reacts to the voice level
  if (lvl > .01 || st === 'speaking' || st === 'listening') {
    g.strokeStyle = rgba(acc, .85); g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 128; i++) {
      const a = i / 128 * Math.PI * 2;
      const n = Math.sin(a * 6 + t * 5) * .5 + Math.sin(a * 11 - t * 7) * .3 + Math.sin(a * 3 + t * 2) * .2;
      const r = R * .72 + n * R * .09 * (lvl + (st === 'speaking' ? .25 : .05));
      i ? g.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)) : g.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
    g.closePath(); g.stroke();
  }

  // h. core disc
  const rg = R * .66, cgr = g.createRadialGradient(cx, cy, 0, cx, cy, rg);
  cgr.addColorStop(0, rgba(acc, .12 + lvl * .25 + pulse * .2)); cgr.addColorStop(.75, st === 'alert' ? 'rgba(40,6,14,.88)' : 'rgba(4,30,46,.85)'); cgr.addColorStop(1, rgba(acc, .25));
  g.fillStyle = cgr; g.beginPath(); g.arc(cx, cy, rg, 0, 7); g.fill();
  const p2 = .5 + .5 * Math.sin(t * 2.4);
  arc(g, cx, cy, rg, 0, 360 * drawIn(.8), 1.5 + p2, rgba(acc, .45 + .4 * p2), true);
  for (let k = 0; k < 6; k++) arc(g, cx, cy, rg * .9, spin * 12 + k * 60 + 8, 34 * drawIn(.9), 4, rgba(hud.accent, .22));
  // thinking: orbiting particles
  if (st === 'thinking') for (let k = 0; k < 3; k++) {
    const a = t * (2.2 + k * .7) + k * 2.1, r = rg * (.45 + k * .14);
    g.fillStyle = hud.amber; g.beginPath(); g.arc(cx + r * Math.cos(a), cy + r * Math.sin(a), 3.2, 0, 7); g.fill();
  }
  g.restore();
}

export function startHud(bgCanvas, coreCanvas) {
  const t0 = performance.now();
  function frame(now) {
    const t = reduce ? 3 : (now - t0) / 1000;
    const [gb, bw, bh] = fit(bgCanvas);
    const r = coreCanvas.getBoundingClientRect();
    drawBg(gb, bw, bh, t, r.left + r.width / 2, r.top + r.height / 2);
    const [gc, cw, ch] = fit(coreCanvas);
    gc.clearRect(0, 0, cw, ch);
    drawCore(gc, cw, ch, t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** Draws a targeting reticle over the camera view. lock: 0..1 progress. */
export function drawReticle(cv, t, lock, label) {
  const [g, w, h] = fit(cv);
  g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, s = Math.min(w, h) * (.32 - lock * .08), acc = lock >= 1 ? hud.amber : hud.accent;
  g.strokeStyle = acc; g.lineWidth = 2;
  const k = s * .35;
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    g.beginPath(); g.moveTo(cx + dx * s, cy + dy * (s - k)); g.lineTo(cx + dx * s, cy + dy * s); g.lineTo(cx + dx * (s - k), cy + dy * s); g.stroke();
  }
  g.setLineDash([4, 6]); g.beginPath(); g.arc(cx, cy, s * .55, t * 2, t * 2 + Math.PI * 1.5); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(cx - 10, cy); g.lineTo(cx + 10, cy); g.moveTo(cx, cy - 10); g.lineTo(cx, cy + 10); g.stroke();
  const sy = cy - s + ((t * .8) % 1) * s * 2;
  g.strokeStyle = rgba(acc, .6); g.beginPath(); g.moveTo(cx - s, sy); g.lineTo(cx + s, sy); g.stroke();
  g.fillStyle = acc; g.font = '12px ui-monospace, monospace';
  g.fillText(label, cx - s, cy + s + 22);
  g.fillText(`LOCK ${Math.round(lock * 100)}%`, cx + s - 70, cy - s - 10);
}
