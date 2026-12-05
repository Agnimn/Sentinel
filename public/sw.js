/**
 * DataShadow Web — Minimal Offline Service Worker
 *
 * Pre-caches static frontend assets on install and serves them cache-first so
 * the app shell loads offline. Never intercepts or caches /api/* requests and
 * never stores any user input or derived results.
 */

'use strict';

const CACHE_NAME = 'datashadow-static-v1';

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/classifier.js',
  '/router.js',
  '/worker.js',
  '/minimizer.js',
  '/scoring.js',
  '/app.js',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(STATIC_ASSETS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) {
            return key !== CACHE_NAME;
          })
          .map(function (oldKey) {
            return caches.delete(oldKey);
          })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // NEVER cache or intercept /api/* requests
  if (url.pathname.startsWith('/api/')) return;

  // Serve static assets cache-first; fall back to network without caching dynamic URLs
  event.respondWith(
    caches.match(request).then(function (cached) {
      if (cached) return cached;
      return fetch(request);
    })
  );
});
