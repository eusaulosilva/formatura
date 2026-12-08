// Service Worker mínimo para habilitar instalação PWA (Chrome/Edge/Android)
// Sem interceptar chamadas de API (Apps Script / Google Drive) para nunca servir dados obsoletos.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // Pass-through nativo — áudio offline já é gerenciado pelo IndexedDB (offlineAudioCache.js)
});
