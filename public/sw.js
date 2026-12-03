// Service worker: solo guarda la CARCASA de la app (HTML, CSS, JS, fuentes, iconos) para que abra al instante y sin conexión.
// Nunca toca /api/* (datos, sesión, precios): esas peticiones van siempre a la red, así los números son siempre los reales.
const CACHE = 'patrimonio-shell-v3';
const SHELL = ['/', '/app.css', '/app.js', '/theme.js', '/pwa.js', '/ui/auth.js', '/ui/charts.js', '/ui/format.js', '/ui/icons.js', '/ui/motion.js', '/ui/wealth.js', '/ui/celebrate.js', '/ui/journey.js',
  '/vendor/gsap.min.js', '/vendor/ScrollTrigger.min.js', '/vendor/fonts/geist-latin-wght-normal.woff2', '/vendor/fonts/instrument-serif-latin-400-normal.woff2',
  '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(SHELL.map((u) => c.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/descargas/')) return; // la red decide
  const fontOrVendor = /^\/(vendor|icons)\//.test(url.pathname);
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (fontOrVendor) { // inmutables: primero la copia guardada
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    try { // el resto: red primero (siempre la versión nueva) y copia guardada si no hay conexión
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') if (req.mode !== 'navigate' || url.pathname === '/') cache.put(req.mode === 'navigate' ? '/' : req, res.clone()).catch(() => {});
      return res;
    } catch {
      const hit = await cache.match(req.mode === 'navigate' ? (url.pathname === '/' ? '/' : '/') : req);
      if (hit) return hit;
      throw new Error('Sin conexión');
    }
  })());
});
