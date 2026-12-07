// Garde l'app sur le téléphone pour qu'elle s'ouvre vite, même avec un mauvais réseau.
// La page est toujours redemandée en ligne d'abord, pour recevoir les mises à jour.
const CACHE = 'karaoke-v2';
const SHELL = ['./', './index.html', './app.css', './app.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
// Fichiers de l'app qui changent à chaque mise à jour : toujours redemandés en ligne d'abord.
const FRESH = /\/(app\.js|app\.css)$/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const path = new URL(req.url).pathname;
  const isPage = req.mode === 'navigate' || path.endsWith('.html') || FRESH.test(path);
  if (isPage) {
    // en ligne d'abord, la copie gardée sert seulement hors connexion
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return r;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
    return;
  }
  // icônes, dictionnaire japonais, scripts : copie gardée d'abord
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return r;
  })));
});
