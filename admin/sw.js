/* RAAHA Owner App — service worker.
   Stores ONLY the offline notice and the app icons. It never stores pages, scripts, API responses,
   customer, booking or financial data: every Admin page and every database request always goes
   to the network, so signing out leaves nothing behind on the phone. */
'use strict';
var CACHE = 'raaha-owner-shell-v1';
var SHELL = ['/admin/offline.html', '/admin/icons/icon-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  // Only page loads inside /admin/ are handled, and only to show the offline notice when there is no connection.
  // Everything else (database, sign-in, scripts, photos) is left to the browser untouched.
  if (req.mode !== 'navigate') return;
  e.respondWith(fetch(req).catch(function () {
    return caches.match('/admin/offline.html');
  }));
});
