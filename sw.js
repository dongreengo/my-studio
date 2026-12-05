/* Service worker : garde une copie de l'appli sur l'appareil pour qu'elle marche hors ligne.
   À CHAQUE MISE À JOUR : augmenter VERSION (même numéro que src/config.js) et compléter FICHIERS si besoin. */
const VERSION = '0.14.0';
const CACHE = `my-studio-${VERSION}`;

/* Fichiers gardés dès l'installation. Les gros fichiers (moteur de détourage .wasm, modèle)
   sont mis de côté seulement à leur première utilisation. */
const FICHIERS = [
  './', './index.html', './manifest.webmanifest',
  './css/base.css', './css/mise-en-page.css', './css/composants.css',
  './polices/inter.woff2', './polices/bricolage.woff2',
  './icones/icon-192.png', './icones/icon-512.png', './icones/icon-maskable-512.png', './icones/apple-touch-icon.png',
  './src/main.js', './src/config.js',
  './src/noyau/bus.js', './src/noyau/utils.js', './src/noyau/stockage.js', './src/noyau/depot.js',
  './src/noyau/historique.js', './src/noyau/etat.js',
  './src/ui/icones.js', './src/ui/theme.js', './src/ui/toast.js', './src/ui/mise-en-page.js',
  './src/photos/photos.js', './src/photos/rendu.js', './src/photos/prisedevue.js', './src/photos/habillage.js', './src/rotation/rotation.js', './src/export/gif.js',
  './src/detourage/moteur.js', './src/detourage/travailleur.js', './src/detourage/actions.js', './src/detourage/editeur.js', './src/photos/recadrage.js', './src/photos/loupes.js', './src/photos/calques.js', './src/photos/eclairage.js', './src/photos/composer.js', './src/photos/spots.js', './src/ui/android.js',
  './vendor/onnxruntime/ort.wasm.min.mjs', './vendor/onnxruntime/ort-wasm-simd-threaded.mjs',
  './src/panneaux/objets.js', './src/panneaux/studio.js', './src/panneaux/fiche.js', './src/panneaux/atelier.js', './src/panneaux/reglages.js',
  './src/panneaux/annonce.js', './src/panneaux/suivi.js',
  './src/plateformes/index.js', './src/plateformes/leboncoin.js', './src/plateformes/vinted.js',
  './src/annonce/modeles.js', './src/annonce/prompt.js', './src/annonce/generer.js',
  './src/ia/ia.js', './src/ia/fournisseurs.js',
  './src/export/zip.js', './src/export/export.js', './src/export/sauvegarde.js',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' : on prend les fichiers sur le réseau, pas une vieille copie du navigateur.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const nom of await caches.keys()) if (nom.startsWith('my-studio-') && nom !== CACHE && nom !== 'my-studio-modeles') await caches.delete(nom); // le modèle de détourage reste
    await self.clients.claim();
  })());
});

/* L'appli demande d'activer la nouvelle version quand l'utilisateur clique « Mettre à jour ». */
self.addEventListener('message', (e) => { if (e.data === 'activer') self.skipWaiting(); });

/* En-têtes d'« isolation » : ils permettent au détourage d'utiliser tous les cœurs du processeur
   (3 à 4 fois plus rapide). GitHub Pages ne sait pas les envoyer, alors le service worker les ajoute. */
function avecIsolation(rep) {
  const entetes = new Headers(rep.headers);
  entetes.set('Cross-Origin-Opener-Policy', 'same-origin');
  entetes.set('Cross-Origin-Embedder-Policy', 'credentialless');
  return new Response(rep.body, { status: rep.status, statusText: rep.statusText, headers: entetes });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // appels IA, etc. : on ne s'en mêle pas
  // Le modèle de détourage (46 Mo) a son propre cache, géré par src/detourage/travailleur.js.
  if (url.pathname.includes('/modeles/')) return;

  // Ouverture d'une page : toujours l'appli en cache (marche hors ligne, ignore ?parametres).
  if (req.mode === 'navigate') {
    e.respondWith((async () => avecIsolation((await caches.match('./index.html')) || (await fetch(req))))());
    return;
  }
  // Fichiers de l'appli : copie locale d'abord, sinon réseau (et on garde une copie pour la prochaine fois).
  // Les scripts des « travailleurs » (détourage) doivent aussi porter les en-têtes d'isolation.
  e.respondWith((async () => {
    const enCache = await caches.match(req, { ignoreSearch: true });
    if (enCache) return avecIsolation(enCache);
    const rep = await fetch(req);
    if (rep.ok && rep.type === 'basic') (await caches.open(CACHE)).put(req, rep.clone());
    return rep.type === 'opaque' ? rep : avecIsolation(rep);
  })());
});
