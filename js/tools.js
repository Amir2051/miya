// Capabilities. The model triggers them by writing an action tag on its own line:
//   [[timer {"seconds": 300, "label": "tea"}]]
// This works with any model (no native function calling needed). Actions marked `data` send their
// result back to the model so it can answer with it.
import { panel, md } from './ui.js';
import { hud } from './hud.js';
import { addMemory, getSettings } from './store.js';

export const ACTION_RE = /\[\[\s*([a-z_]+)\s*(\{[\s\S]*?\})?\s*\]\]/gi;

export function actionGuide() {
  return `You control a holographic HUD. To act, write an action tag on its own line, exactly like [[name {"arg": "value"}]]. Available actions:
- [[weather {"place": "Paris"}]] current weather and forecast (omit place for the user's location). Returns data.
- [[lookup {"query": "black holes"}]] encyclopedia summary from Wikipedia. Returns data.
- [[locate {}]] the user's approximate location. Returns data.
- [[scan {"question": "what is this?"}]] look through the camera with a targeting scan. Returns an image.
- [[diagnostics {}]] run a device self-diagnostic. Returns data.
- [[timer {"seconds": 300, "label": "tea"}]] countdown on the HUD with an alert.
- [[remember {"fact": "user likes jazz"}]] save a lasting fact about the user.
- [[panel {"title": "Plan", "content": "markdown"}]] show a holographic panel (lists, tables, notes).
- [[open {"url": "https://..."}]] offer a link button.
- [[alert {"on": true}]] red alert mode (use only for real emergencies or when asked); {"on": false} to stand down.
- [[accent {"color": "#7dffb2"}]] change the HUD colour.
- [[protocol {"name": "morning briefing"}]] run a saved protocol.
Rules: use an action only when it helps. After a "Returns data" action, stop and wait: the result comes back as a message starting with ACTION RESULT, then answer naturally. Never invent results. Never show the tag syntax to the user in explanations.`;
}

/** Splits a reply into visible text and actions. */
export function parseActions(text) {
  const actions = [];
  const visible = text.replace(ACTION_RE, (_, name, json) => {
    let args = {};
    if (json) { try { args = JSON.parse(json); } catch { args = {}; } }
    actions.push({ name: name.toLowerCase(), args });
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { visible, actions };
}

/** Hides a partly-streamed tag so "[[time" never flashes on screen. */
export function hidePartial(text) {
  return text.replace(ACTION_RE, '').replace(/\[\[[^\]]*$/, '').replace(/\[$/, '');
}

// ---------- helpers ----------
async function getJSON(url, opts) { const r = await fetch(url, opts); if (!r.ok) throw new Error(`${r.status}`); return r.json(); }

let geo = null;
function position() {
  return new Promise((res, rej) => {
    if (geo && Date.now() - geo.at < 10 * 60e3) return res(geo);
    if (!navigator.geolocation) return rej(new Error('no geolocation in this browser'));
    navigator.geolocation.getCurrentPosition(p => { geo = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; res(geo); },
      e => rej(new Error(e.message || 'location denied')), { timeout: 10000, maximumAge: 600000 });
  });
}

const WMO = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains', 80: 'showers', 81: 'heavy showers',
  82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'severe thunderstorm' };

export async function weather(place) {
  let lat, lon, name;
  if (place) {
    const g = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(place)}`);
    if (!g.results?.length) throw new Error(`no place called ${place}`);
    ({ latitude: lat, longitude: lon } = g.results[0]); name = `${g.results[0].name}, ${g.results[0].country || ''}`;
  } else { const p = await position(); lat = p.lat; lon = p.lon; name = 'your location'; }
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=3`);
  const c = w.current, d = w.daily;
  const env = document.getElementById('envRows');
  env.innerHTML = `<div class="kv"><span>${md(name)}</span><span></span></div>
    <div class="kv"><span>NOW</span><span>${Math.round(c.temperature_2m)}° · ${WMO[c.weather_code] || ''}</span></div>
    <div class="kv"><span>FEELS</span><span>${Math.round(c.apparent_temperature)}°</span></div>
    <div class="kv"><span>HUMIDITY</span><span>${c.relative_humidity_2m}%</span></div>
    <div class="kv"><span>WIND</span><span>${Math.round(c.wind_speed_10m)} km/h</span></div>`;
  return `Weather for ${name}: now ${c.temperature_2m}°C (feels ${c.apparent_temperature}°C), ${WMO[c.weather_code] || 'code ' + c.weather_code}, humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h. ` +
    d.time.map((t, i) => `${t}: ${d.temperature_2m_min[i]}–${d.temperature_2m_max[i]}°C, ${WMO[d.weather_code[i]] || ''}, rain chance ${d.precipitation_probability_max[i]}%`).join('; ');
}

async function lookup(q) {
  const lang = (navigator.language || 'en').slice(0, 2);
  const s = await getJSON(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=1&srsearch=${encodeURIComponent(q)}`);
  const hit = s.query?.search?.[0]; if (!hit) return `Nothing found on Wikipedia for "${q}".`;
  const p = await getJSON(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`);
  return `Wikipedia, "${p.title}": ${p.extract} (source: ${p.content_urls?.desktop?.page || ''})`;
}

async function locate() {
  const p = await position();
  let where = '';
  try {
    const r = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${p.lat}&lon=${p.lon}`, { headers: { 'Accept-Language': navigator.language || 'en' } });
    where = r.display_name || '';
  } catch { /* coordinates only */ }
  return `Approximate location: ${where || 'unknown place'} (lat ${p.lat.toFixed(3)}, lon ${p.lon.toFixed(3)}, accuracy ±${Math.round(p.acc)} m).`;
}

export async function diagnostics() {
  const n = navigator, rows = [];
  const bat = n.getBattery ? await n.getBattery().catch(() => null) : null;
  if (bat) rows.push(['Power', `${Math.round(bat.level * 100)}% ${bat.charging ? '(charging)' : ''}`]);
  rows.push(['Network', n.onLine ? `online${n.connection?.effectiveType ? ' · ' + n.connection.effectiveType : ''}` : 'offline']);
  if (n.hardwareConcurrency) rows.push(['CPU cores', n.hardwareConcurrency]);
  if (n.deviceMemory) rows.push(['Memory', `≈${n.deviceMemory} GB`]);
  rows.push(['Screen', `${screen.width}×${screen.height} @${devicePixelRatio}x`]);
  rows.push(['Platform', n.userAgentData?.platform || n.platform || 'unknown']);
  if (n.storage?.estimate) { const e = await n.storage.estimate(); rows.push(['Local storage', `${(e.usage / 1e6).toFixed(1)} MB used`]); }
  rows.push(['Uptime (this session)', `${Math.round(performance.now() / 60000)} min`]);
  const p = panel('Self-diagnostic', 'Running…', { id: 'p-diag' });
  const body = p.querySelector('.body'); body.innerHTML = '';
  for (const [k, v] of rows) {
    await new Promise(r => setTimeout(r, 180));
    const d = document.createElement('div'); d.className = 'kv'; d.innerHTML = `<span>${md(k)}</span><span>${md(String(v))} <i></i></span>`; body.append(d);
  }
  return 'Diagnostic: ' + rows.map(([k, v]) => `${k}: ${v}`).join('; ') + '. All systems nominal.';
}

// ---------- timers ----------
const timers = [];
export function addTimer(seconds, label, onDone) {
  seconds = Math.max(1, Math.min(86400, Math.round(Number(seconds) || 0)));
  timers.push({ end: Date.now() + seconds * 1000, label: String(label || 'timer').slice(0, 40), total: seconds, onDone });
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  renderTimers();
  return seconds;
}
function fmt(s) { s = Math.max(0, Math.ceil(s)); const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }
function renderTimers() {
  const el = document.getElementById('timerRows');
  if (!timers.length) { el.innerHTML = '<div class="muted">No active timers</div>'; return; }
  el.innerHTML = timers.map(t => { const left = (t.end - Date.now()) / 1000; return `<div class="kv"><span>${md(t.label)}</span><span>${fmt(left)}</span></div><div class="meter"><b style="width:${100 * left / t.total}%"></b></div>`; }).join('');
}
setInterval(() => {
  for (let i = timers.length - 1; i >= 0; i--) if (Date.now() >= timers[i].end) { const t = timers.splice(i, 1)[0]; t.onDone?.(t.label); }
  if (timers.length || document.querySelector('#timerRows .kv')) renderTimers();
}, 1000);

export function parseDuration(str) {
  let total = 0; const re = /(\d+(?:\.\d+)?)\s*(h|hr|hour|m|min|minute|s|sec|second)s?/gi; let m;
  while ((m = re.exec(str))) total += Number(m[1]) * ({ h: 3600, hr: 3600, hour: 3600, m: 60, min: 60, minute: 60, s: 1, sec: 1, second: 1 }[m[2].toLowerCase()]);
  if (!total && /^\d+$/.test(str.trim())) total = Number(str) * 60;
  return total;
}

// ---------- run one action ----------
/** ctx: { scan(question) → dataURL, say(text), log(text, cls), runProtocol(name), setAccent(hex) }
 *  Returns { data?: string, image?: string } when the result should go back to the model. */
export async function runAction(a, ctx) {
  const { name, args } = a;
  try {
    switch (name) {
      case 'weather': return { data: await weather(args.place) };
      case 'lookup': return { data: await lookup(args.query || args.q || '') };
      case 'locate': return { data: await locate() };
      case 'diagnostics': return { data: await diagnostics() };
      case 'scan': { const img = await ctx.scan(args.question || ''); return img ? { data: `Camera image captured. ${args.question || 'Describe what you see.'}`, image: img } : { data: 'The camera is unavailable or was cancelled.' }; }
      case 'timer': { const s = addTimer(args.seconds || parseDuration(String(args.duration || '')), args.label, l => ctx.timerDone(l)); ctx.log(`Timer set: ${args.label || 'timer'} (${fmt(s)})`, 'sys'); return null; }
      case 'remember': if (args.fact) { addMemory(args.fact); ctx.log(`Saved to memory: ${args.fact}`, 'sys'); } return null;
      case 'panel': panel(args.title || 'Panel', String(args.content || '')); return null;
      case 'open': {
        let u; try { u = new URL(args.url); } catch { return null; }
        if (!/^https?:$/.test(u.protocol)) return null;
        const a2 = document.createElement('a'); a2.href = u.href; a2.target = '_blank'; a2.rel = 'noopener noreferrer'; a2.textContent = `Open ${u.hostname}`;
        a2.style.cssText = 'display:inline-block;padding:10px 16px;border:1px solid var(--acc);border-radius:8px;color:var(--acc);text-decoration:none';
        panel('Link', a2); return null;
      }
      case 'alert': document.body.classList.toggle('red', args.on !== false); hud.state = args.on !== false ? 'alert' : 'idle'; return null;
      case 'accent': if (/^#[0-9a-f]{6}$/i.test(args.color || '')) ctx.setAccent(args.color); return null;
      case 'protocol': ctx.runProtocol(args.name || ''); return null;
      default: return null;
    }
  } catch (e) {
    return { data: `Action ${name} failed: ${e.message}` };
  }
}

export function protocols() { return getSettings().protocols || []; }
