/* Lets the system be installed on a phone or computer. It does not store pages: the system always runs live. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* straight to the network */ });
