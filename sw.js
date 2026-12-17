// Gør appen brugbar uden net: appens egne filer, vinfiler og de kortudsnit, du har set.
const VERSION = 'rejseapp-v1';
const SKAL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'ikon-180.png', 'ikon-192.png', 'ikon-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SKAL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION && n !== 'kort').map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Kortudsnit: gem dem, du har set (ingen massehentning – OSM's regler)
  if (u.hostname === 'tile.openstreetmap.org') {
    e.respondWith(caches.open('kort').then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  // Appens filer og vinfiler: net først (så opdateringer kommer med), ellers det gemte
  if (u.origin === location.origin || u.hostname === 'cdnjs.cloudflare.com') {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const k = r.clone(); caches.open(VERSION).then(c => c.put(e.request, k)); }
      return r;
    }).catch(() => caches.match(e.request).then(h => h || caches.match('index.html'))));
  }
});
