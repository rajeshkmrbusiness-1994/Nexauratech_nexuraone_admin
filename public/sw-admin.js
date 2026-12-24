// Scoped Service Worker for Standalone Nexaura Admin App (/admin)
const ADMIN_CACHE = 'nexaura-admin-app-v1';
const ADMIN_PRECACHE = [
  '/admin',
  '/manifest-admin.json',
  '/icons/admin-192x192.png',
  '/icons/admin-512x512.png',
  '/icons/admin-apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(ADMIN_CACHE).then((cache) => cache.addAll(ADMIN_PRECACHE).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('nexaura-admin-app-') && k !== ADMIN_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache live admin API responses (always fresh & auth-checked)
  if (url.pathname.startsWith('/api/')) return;

  // Network-first for HTML navigation, cache fallback for offline resilience
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(ADMIN_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('/admin'))
    );
    return;
  }

  // Cache-first for static icons/fonts/assets
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(ADMIN_CACHE).then((c) => c.put(req, clone)).catch(() => {});
            }
            return res;
          })
      )
    );
  }
});
