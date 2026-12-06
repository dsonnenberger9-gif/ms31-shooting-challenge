const PREFIX = 'ms31-shooting-challenge:';
const CACHE = PREFIX + '2.1.5';
const FILES = [
  './', './index.html', './style.css', './game.mjs', './app.mjs', './manifest.webmanifest',
  './speech.mjs', './speech-check.mjs', './tv.html', './tv-display.js', './icon-180.png', './icon-192.png', './icon-512.png'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(url => new Request(url, {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(PREFIX) && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const fallback = request.mode === 'navigate' ? (new URL(request.url).pathname.endsWith('/tv.html') ? './tv.html' : './') : request;
    try {
      const response = await fetch(request, {cache:'no-cache'});
      if (response.ok) return response;
    } catch {}
    return (await cache.match(fallback, {ignoreSearch:true})) || Response.error();
  }));
});
