/* صدقة جارية — service worker
   App shell, icons and fonts are cached so the app opens offline.
   Prayer times are computed inside the app, so they work with no network.
   Quran text is network-first (a surah you already read stays readable offline).
   Recitation audio is never cached: it streams from the CDN and the app falls
   back to the text when there is no connection. */

const VERSION = 'sadaqa-v1';
const SHELL = VERSION + '-shell';
const RUNTIME = VERSION + '-runtime';

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(SHELL_FILES.map(async file => {
      try {
        const res = await fetch(new Request(file, { cache: 'reload' }));
        if (res && (res.ok || res.type === 'opaque')) await cache.put(file, res);
      } catch (e) { /* one missing file must not fail the whole install */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== SHELL && k !== RUNTIME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isQuranText = url => url.hostname === 'api.alquran.cloud';
const isFont = url => url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
const isAudio = url => url.hostname === 'cdn.islamic.network';

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (isAudio(url)) return;                      // stream straight from the network

  // Page loads: network first, cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const cache = await caches.open(SHELL);
          cache.put('./index.html', fresh.clone());
        }
        return fresh;
      } catch (e) {
        return (await caches.match('./index.html')) ||
               (await caches.match('./')) ||
               new Response('<h1>offline</h1>', { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // Same-origin assets: cache first, refresh in the background.
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) {
        fetch(req).then(res => {
          if (res && res.ok) caches.open(SHELL).then(c => c.put(req, res));
        }).catch(() => {});
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await caches.open(SHELL);
          cache.put(req, res.clone());
        }
        return res;
      } catch (e) {
        return Response.error();
      }
    })());
    return;
  }

  // Quran text: network first, last read surah available offline.
  if (isQuranText(url)) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await caches.open(RUNTIME);
          cache.put(req, res.clone());
        }
        return res;
      } catch (e) {
        const hit = await caches.match(req);
        if (hit) return hit;
        return Response.error();               // app shows its own offline text
      }
    })());
    return;
  }

  // Web fonts: cache first so the app keeps its typefaces offline.
  if (isFont(url)) {
    event.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) {
          const cache = await caches.open(RUNTIME);
          cache.put(req, res.clone());
        }
        return res;
      } catch (e) {
        return Response.error();
      }
    })());
  }
});
