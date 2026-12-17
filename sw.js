/* Service worker: funciona sin conexión y se actualiza solo.
   Cuando cambies cualquier archivo de la app, sube el número de VERSION
   para que el iPhone descargue la nueva versión. */
const VERSION = 'v1.9.0';
const CACHE = `finanzas-${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/db.js',
  './js/store.js',
  './js/utils.js',
  './js/ui.js',
  './js/charts.js',
  './js/calc.js',
  './js/config.js',
  './js/sync.js',
  './js/views/login.js',
  './js/imageeditor.js',
  './js/bgremove.js',
  './js/prices.js',
  './js/cards.js', './js/emojis.js', './js/snow.js', './js/views/gustos.js',
  './js/views/comparar.js',
  './js/views/resumen.js',
  './js/views/meses.js',
  './js/views/productos.js',
  './js/views/servicios.js',
  './js/views/metas.js',
  './js/views/ajustes.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Red primero (para recibir actualizaciones), caché como respaldo sin conexión.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./#/meses');
    })
  );
});
