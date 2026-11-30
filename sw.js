// sw.js - Service Worker con precaché del App Shell (rutas relativas)
var CACHE_NOMBRE = 'geo-consciente-v3';

var APP_SHELL = [
  './',
  './index.html',
  './styles.css',
  './geo-helper.js',   // Módulo de geolocalización incluido en el precaché
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NOMBRE)
      .then(function (cache) { return cache.addAll(APP_SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (claves) {
        return Promise.all(
          claves
            .filter(function (clave) { return clave !== CACHE_NOMBRE; })
            .map(function (clave) { return caches.delete(clave); })
        );
      })
      .then(function () { return self.clients.claim(); })
  );
});

// Cache First para el App Shell; red para lo demás (p. ej. enlaces a mapas)
self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(function (respuestaCache) {
      return respuestaCache || fetch(event.request).catch(function () {
        if (event.request.mode === 'navigate') return caches.match('./index.html');
      });
    })
  );
});
