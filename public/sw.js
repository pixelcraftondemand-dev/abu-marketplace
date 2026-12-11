/* Makes ABU installable, quick to reopen and polite when the network drops.
   Only public files are kept on the phone. Anything under /api is left to the network, so
   orders, accounts and prices are never stored or shown out of date. */
const SHELL = 'abu-shell-v1';
const FILES = 'abu-files-v1';
const MAX_FILES = 160;
const OFFLINE = ['/offline.html', '/icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('abu-') && n !== SHELL && n !== FILES).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function fromCacheFirst(request) {
  const cache = await caches.open(FILES);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  // The host answers a missing file with the home page, so never keep HTML under a file's name.
  const type = response.headers.get('content-type') || '';
  if (response.status === 200 && !type.includes('text/html')) {
    await cache.put(request, response.clone()).catch(() => {});
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_FILES)).map((key) => cache.delete(key)));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
  } else if (url.pathname === '/icons/icon-192.png') {
    event.respondWith(caches.match(request).then((saved) => saved || fetch(request)));
  } else if (/^\/(assets|products|images)\//.test(url.pathname)) {
    event.respondWith(fromCacheFirst(request));
  }
});
