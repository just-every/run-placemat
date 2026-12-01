// Only the identity-free outage document and its static assets go in Cache Storage.
// Bump when the cached shell or its required assets change.
const cacheName = 'placemat-outage-shell-v2';
const shell = '/app/outage';
const assets = [
  '/placemat-outage.js',
  '/placemat-ui.js',
  '/placemat.css',
  '/rer-theme.css',
  '/fonts/fonts.css',
  '/fonts/hanken-grotesk/hanken-grotesk-latin-wght-normal.woff2',
  '/fonts/hanken-grotesk/hanken-grotesk-latin-ext-wght-normal.woff2',
  '/fonts/jetbrains-mono/jetbrains-mono-latin-400-normal.woff2',
  '/fonts/jetbrains-mono/jetbrains-mono-latin-500-normal.woff2',
  '/brand/mark.svg',
  '/brand/chevron.svg',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const response = await fetch(shell, { cache: 'no-store', redirect: 'error' });
    if (!response.ok || response.headers.get('x-placemat-outage-shell') !== '1') {
      throw new Error('The outage shell is unavailable.');
    }
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map(url => new Request(url, { cache: 'reload', credentials: 'omit', redirect: 'error' })));
    await cache.put(shell, response);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('placemat-outage-shell-') && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && url.pathname === shell) {
    event.respondWith(openOutagePage(request));
  } else if (assets.includes(url.pathname) && !url.search) {
    event.respondWith((async () => (await (await caches.open(cacheName)).match(request)) || fetch(request))());
  }
});

async function openOutagePage(request) {
  // A Wi-Fi connection may survive a venue outage. Bound the wait for the server
  // and preserve its sign-in redirects or authorization denials when it responds.
  const response = await fetch(request, { signal: AbortSignal.timeout(5000) }).catch(() => undefined);
  if (response && response.status < 500) return response;
  return (await caches.match(shell, { cacheName })) || response || Response.error();
}
