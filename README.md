# MIYA

**An open-source, sci-fi AI assistant that runs in your browser. Bring your own model.**

**Live:** https://amir2051.github.io/miya/

MIYA is a holographic HUD in the spirit of the AI computers from science-fiction films: an animated arc-reactor
core, a boot sequence, floating holographic panels, red alert mode, a camera target scan and voice control.
It has no server and no account: it's a static web app (PWA) that talks straight from your browser to the
AI model **you** choose, and you can install it like an app on a phone, tablet or computer.

> Fork it, rename it, recolour it, give it your own personality. It's MIT licensed.

## What it can do

| Capability | How to use it |
|---|---|
| **Talk** | Tap the core, press the mic or hold **Space**. Optional always-on wake word ("hey miya"). |
| **Any model** | OpenAI, Anthropic Claude, Google Gemini, OpenRouter, Groq, or local **Ollama / LM Studio / llama.cpp**, or any OpenAI-compatible server. |
| **Holographic panels** | Ask for a plan, a table or notes: it opens draggable holo windows. |
| **Target scan** | Press ◎ or say "what am I looking at?": camera scan with a lock-on reticle, then a vision model describes it. |
| **Live data** | Weather (Open-Meteo), encyclopedia lookups (Wikipedia), your location, a device self-diagnostic. No keys needed. |
| **Timers** | "Set a 10 minute timer for tea": countdowns on the HUD, a spoken alert and a notification. |
| **Memory** | "Remember that I like jazz": lasting facts it uses in later chats (stored in your browser). |
| **Protocols** | Named routines of several commands: "run protocol morning briefing". Edit them in Settings. |
| **Red alert** | "Red alert": the whole HUD goes red. "Stand down" to return. |
| **Your own voice** | Use the browser's voices, or point it at your own text-to-speech server. |
| **Offline shell** | Installs as an app and opens without a connection (it needs one to reach online models). |

Slash commands: `/help`, `/timer 5m tea`, `/weather Paris`, `/scan`, `/diag`, `/alert`, `/protocol name`, `/memory`, `/clear`.

## Use it

1. Open **https://amir2051.github.io/miya/**, or run it locally (below).
2. Press **⚙ Settings → Model**, pick a provider, paste your API key (or choose a local server), press **List** and pick a model.
3. Press **Test connection**, then **Save**. Talk or type.

To install: in Chrome/Edge use **Install app** in the address bar; on iPhone/iPad use **Share → Add to Home Screen**; on Android use **Add to Home screen**.

### Run it locally

It's plain HTML, CSS and JavaScript with no build step:

```bash
git clone https://github.com/Amir2051/miya && cd miya
python3 -m http.server 8000
# open http://localhost:8000
```

## Connecting models

| Provider | Base URL | Key |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | yes |
| Anthropic | `https://api.anthropic.com/v1` | yes (sent with Anthropic's browser-access header) |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | yes |
| OpenRouter / Groq | preset | yes |
| Ollama | `http://localhost:11434/v1` | no |
| LM Studio | `http://localhost:1234/v1` | no |
| llama.cpp `llama-server` | `http://localhost:8080/v1` | no |

**Local servers and CORS.** A local server must allow requests from the page's address:

- **Ollama:** start it with `OLLAMA_ORIGINS="https://<you>.github.io" ollama serve` (or `*` to allow any site).
- **LM Studio:** Developer tab → Server settings → turn on **Enable CORS**.
- **llama.cpp:** `llama-server` allows cross-origin requests by default.

A page served over **https** (like GitHub Pages) can call `http://localhost` in Chrome and Edge. To reach a model on
another machine, put it behind https (for example Tailscale Serve or a reverse proxy) or run MIYA locally over http.

**Scans need a vision model** (for example GPT-4o-class, Claude, Gemini, or a local LLaVA/Qwen-VL). Set it in
**Vision model** if your main model can't see images.

## Make it yours

- **No code:** everything (name, wake word, personality, colour, voice, protocols) is in Settings, and you can export/import it.
- **Defaults for your fork:** edit [`miya.config.json`](miya.config.json). Every visitor to your copy starts with those settings.
- **Look:** colours are CSS variables at the top of [`css/miya.css`](css/miya.css); the reactor is drawn in [`js/hud.js`](js/hud.js).
- **New capabilities:** add an action in [`js/tools.js`](js/tools.js): describe it in `actionGuide()` and handle it in `runAction()`.

### How actions work

Instead of provider-specific "function calling", the model writes a tag on its own line, for example
`[[timer {"seconds": 300, "label": "tea"}]]`. MIYA hides the tag, runs the action, and (for data actions such as
weather or lookups) sends the result back so the model can answer. This works with every model, including small local ones.

## Privacy and security

- No backend, no analytics, no tracking. Settings, memory and chat history live in your browser's local storage.
- Your API key is sent **only** to the provider you configure, and is left out of exports.
- Anyone who can use your browser profile can read keys stored there. On shared machines, prefer a local model or a key with a spending limit.
- Weather uses Open-Meteo, lookups use Wikipedia, and "where am I" uses OpenStreetMap's Nominatim, only when you ask.
- Voice recognition uses your browser's speech service (in Chrome this is processed by Google).

## Browser support

Everything works in current Chrome and Edge. Safari and Firefox work for chat, panels, timers and scans; the wake word
needs a browser with the Web Speech API (Chrome, Edge, Safari).

## Project layout

```
index.html            page and settings dialog
css/miya.css          HUD styles
js/app.js             boot, conversation loop, commands, scan, settings
js/hud.js             animated background, reactor core, scan reticle
js/providers.js       streaming chat for OpenAI-style, Anthropic and Gemini
js/tools.js           actions (weather, lookup, timers, panels, alert, ...)
js/voice.js           speech in/out and wake word
js/store.js           settings, memory, history
miya.config.json      defaults for your copy
sw.js, manifest.webmanifest, icons/   installable PWA
```

## Licence

MIT. MIYA is an original project; it isn't affiliated with any film or studio.
