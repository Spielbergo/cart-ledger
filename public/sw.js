// Caches the app shell so CartLedger opens without a signal. Records are cached by Firestore itself.
const CACHE = 'cartledger-shell-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const page = await fetch('/', { cache: 'no-cache' });
      const html = await page.clone().text();
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.put('/', page);
      await cache.addAll([...assets, '/manifest.webmanifest', '/icons/icon-192.png']);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cartledger-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // Leave sign-in helpers, Firebase, weather and OCR downloads to the network.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/__/')) return;

  const save = async (key, response) => {
    if (response.ok) await (await caches.open(CACHE)).put(key, response.clone());
    return response;
  };

  if (request.mode === 'navigate') {
    // Network first, so a new deployment shows up on the next open.
    event.respondWith(fetch(request).then((r) => save('/', r)).catch(() => caches.match('/')));
  } else {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((r) => save(request, r))));
  }
});
