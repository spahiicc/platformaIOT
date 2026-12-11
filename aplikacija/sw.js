/* ASD Garden web: keeps the app itself available offline. Live data (Firebase, Open-Meteo) always goes to the network. */
const CACHE = 'asd-garden-2976814174';
const SHELL = ["./","./index.html","./manifest.webmanifest","./firebase-app-compat.js","./firebase-auth-compat.js","./firebase-database-compat.js","./icons/apple-touch-icon.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon.svg"];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('asd-garden-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  const path = new URL(r.url).pathname;
  /* Only this app's own folder (the rest of the website is not the app's business). */
  if (!path.startsWith(new URL('./', self.registration.scope).pathname)) return;
  if (r.mode === 'navigate' || path.endsWith('/index.html')) {
    /* Newest version when online, cached copy when not. */
    e.respondWith(fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put('./index.html', c)); } return res; }).catch(() => caches.match('./index.html')));
    return;
  }
  /* Everything else (SDK, icons, the 3D engine tour3d.js): cache first, kept after the first load. */
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
    if (res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then(x => x.put(r, c)); }
    return res;
  })));
});

/* Tapping a notification opens the app on the Obavijesti tab. */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.postMessage({ open: 'notifs' }); return c.focus(); } }
    return self.clients.openWindow('./#obavijesti');
  }));
});
