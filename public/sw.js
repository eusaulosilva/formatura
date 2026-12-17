// Service Worker seguro (Network-First com fallback offline apenas para arquivos estáticos do próprio app)
// Nunca faz cache de requisições ao Google Apps Script, Google Drive ou domínios externos.
const CACHE_NAME = 'formatura-shell-v3';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Só intercepta arquivos da própria origem (nunca Apps Script / Drive / APIs externas)
  if (url.origin !== self.location.origin) return;

  const isNavigate = req.mode === 'navigate';
  const isAssetPath = url.pathname.startsWith('/assets/');
  const fetchPromise = isNavigate
    ? fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' })
    : fetch(req);

  event.respondWith(
    fetchPromise
      .then((networkResp) => {
        if (networkResp && networkResp.ok && networkResp.type === 'basic') {
          const contentType = (networkResp.headers.get('content-type') || '').toLowerCase();
          // Nunca faz cache de HTML servido por engano em URLs /assets/*.js ou *.css
          if (!isAssetPath || !contentType.includes('text/html')) {
            const copy = networkResp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
        }
        return networkResp;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (isNavigate) {
          return (await caches.match('/index.html')) || (await caches.match('/'));
        }
        return Response.error();
      })
  );
});
