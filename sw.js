/* Service worker : garde une copie de l'appli sur l'appareil pour qu'elle marche hors ligne.
   À CHAQUE MISE À JOUR : augmenter VERSION (même numéro que src/config.js) et compléter FICHIERS si besoin. */
const VERSION = '0.2.0';
const CACHE = `my-studio-${VERSION}`;

const FICHIERS = [
  './', './index.html', './manifest.webmanifest',
  './css/base.css', './css/mise-en-page.css', './css/composants.css',
  './polices/inter.woff2', './polices/bricolage.woff2',
  './icones/icon-192.png', './icones/icon-512.png', './icones/icon-maskable-512.png', './icones/apple-touch-icon.png',
  './src/main.js', './src/config.js',
  './src/noyau/bus.js', './src/noyau/utils.js', './src/noyau/stockage.js', './src/noyau/depot.js',
  './src/noyau/historique.js', './src/noyau/etat.js',
  './src/ui/icones.js', './src/ui/theme.js', './src/ui/toast.js', './src/ui/mise-en-page.js',
  './src/photos/photos.js',
  './src/panneaux/objets.js', './src/panneaux/fiche.js', './src/panneaux/atelier.js', './src/panneaux/reglages.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' : on prend les fichiers sur le réseau, pas une vieille copie du navigateur.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const nom of await caches.keys()) if (nom.startsWith('my-studio-') && nom !== CACHE) await caches.delete(nom);
    await self.clients.claim();
  })());
});

/* L'appli demande d'activer la nouvelle version quand l'utilisateur clique « Mettre à jour ». */
self.addEventListener('message', (e) => { if (e.data === 'activer') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // appels IA, etc. : on ne s'en mêle pas

  // Ouverture d'une page : toujours l'appli en cache (marche hors ligne, ignore ?parametres).
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }
  // Fichiers de l'appli : copie locale d'abord, sinon réseau (et on garde une copie pour la prochaine fois).
  e.respondWith((async () => {
    const enCache = await caches.match(req, { ignoreSearch: true });
    if (enCache) return enCache;
    const rep = await fetch(req);
    if (rep.ok && rep.type === 'basic') (await caches.open(CACHE)).put(req, rep.clone());
    return rep;
  })());
});
