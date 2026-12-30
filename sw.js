// Offline app shell. Bump VERSION when you change files so visitors get the update.
const VERSION = 'miya-v2';
const SHELL = ['./', 'index.html', 'css/miya.css', 'js/app.js', 'js/hud.js', 'js/providers.js', 'js/store.js', 'js/tools.js', 'js/ui.js', 'js/voice.js',
  'miya.config.json', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // model and API calls are never cached
  // Network first so updates show up, cache when offline.
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
