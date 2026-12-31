// Network first, so new versions arrive at once; the saved copy is used offline.
const APP = 'signage-app-v1';
const FILES = ['./', 'index.html', 'screen.html', 'admin.css', 'screen.css', 'admin.js', 'player.js', 'backend.js', 'config.js', 'vendor/supabase.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(APP).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(APP).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
