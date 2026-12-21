const scopePath = new URL(self.registration.scope).pathname;
const cachePrefix = 'tabletop-dial-shell:' + scopePath + ':';
const cacheName = cachePrefix + 'v36';
const shell = [
  './index.html', './style.css?v=36', './app.js?v=36', './manifest.webmanifest',
  './icons/board.svg', './icons/board-32.png', './icons/board-180.png',
  './icons/board-192.png', './icons/board-512.png', './icons/board-maskable-512.png',
  './icons/spinner-rare.png', './fonts/kiwi-maru.ttf', './fonts/luckiest-guy.ttf',
  './audio/countdown-60.wav', './audio/countdown-10.wav', './audio/countdown-5.wav',
  './audio/countdown-4.wav', './audio/countdown-3.wav', './audio/countdown-2.wav', './audio/countdown-1.wav',
  './audio/countdown-before-5.wav', './audio/countdown-6.wav', './audio/countdown-7.wav',
  './audio/countdown-8.wav', './audio/countdown-9.wav', './audio/countdown-number-10.wav',
  './audio/countdown-20.wav', './audio/countdown-30.wav', './audio/countdown-180.wav',
  './audio/countdown-300.wav', './audio/countdown-600.wav'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const urls = shell.map(path => new URL(path, self.registration.scope));
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key =>
      (key.startsWith(cachePrefix) && key !== cacheName) ||
      (scopePath === '/mock/' && key.startsWith('tabletop-dial-shell-'))
    ).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function navigation(request) {
  try {
    const response = await fetch(request, { cache: 'no-store' });
    if (response.ok || response.status === 404) return response;
  } catch {
    // The cached app remains available offline.
  }
  const cache = await caches.open(cacheName);
  return (await cache.match('./index.html')) ?? Response.error();
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  if (request.mode === 'navigate' &&
      (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')) {
    event.respondWith(navigation(request));
    return;
  }
  if (shell.some(path => new URL(path, scope).href === url.href)) {
    event.respondWith(caches.open(cacheName).then(cache => cache.match(request)).then(
      response => response || fetch(request)
    ));
  }
});
