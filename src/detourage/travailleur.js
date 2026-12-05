/* Travailleur (Web Worker) de détourage : fait tourner le modèle d'IA en arrière-plan,
   pour que l'appli reste fluide pendant le calcul.
   Messages reçus  : { type: 'detourer', id, image: ImageBitmap }
   Messages envoyés : { type: 'etape', id, texte, avance (0..1) } puis { type: 'fini', id, masque: Uint8ClampedArray, taille }
                      ou { type: 'erreur', id, message } */
import * as ort from '../../vendor/onnxruntime/ort.wasm.min.mjs';

/* Le modèle (46 Mo) est découpé en morceaux de moins de 25 Mo, plus faciles à héberger et à copier ;
   on les recolle à la première utilisation, puis on garde le modèle entier sur l'appareil. */
const MODELE = new URL('../../modeles/isnet-general-use-quint8.onnx', import.meta.url).href;
const MORCEAUX = [0, 1].map((i) => `${MODELE}.part${i}`);
const TAILLE_TOTALE = 46360717;
const CACHE_MODELES = 'my-studio-modeles'; // cache séparé de l'appli : il survit aux mises à jour
const COTE = 1024;                         // taille d'entrée du modèle

ort.env.wasm.wasmPaths = new URL('../../vendor/onnxruntime/', import.meta.url).href;
// Plusieurs cœurs seulement si la page est « isolée » (en-têtes ajoutés par sw.js).
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

let session = null;

/* Télécharge le modèle une seule fois (avec la progression), puis le garde sur l'appareil. */
async function chargerModele(signaler) {
  const cache = await caches.open(CACHE_MODELES);
  let rep = await cache.match(MODELE);
  if (!rep) {
    const morceaux = [];
    let recu = 0;
    for (const url of MORCEAUX) {
      const reseau = await fetch(url);
      if (!reseau.ok) throw new Error(`Téléchargement du modèle impossible (${reseau.status}).`);
      const lecteur = reseau.body.getReader();
      for (;;) {
        const { done, value } = await lecteur.read();
        if (done) break;
        morceaux.push(value); recu += value.length;
        signaler(`Téléchargement du modèle de détourage (une seule fois)… ${Math.round(recu / 1e6)} / ${Math.round(TAILLE_TOTALE / 1e6)} Mo`, 0.6 * recu / TAILLE_TOTALE);
      }
    }
    if (recu !== TAILLE_TOTALE) throw new Error('Modèle incomplet, réessaie avec une meilleure connexion.');
    const blob = new Blob(morceaux);
    // Clé de cache = adresse du modèle entier (fictive) : on ne garde qu'un seul exemplaire.
    await cache.put(MODELE, new Response(blob, { headers: { 'content-type': 'application/octet-stream' } }));
    rep = new Response(blob);
  }
  signaler('Préparation du modèle…', 0.65);
  return ort.InferenceSession.create(new Uint8Array(await rep.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}

/* Image → tenseur [1,3,1024,1024] normalisé comme à l'entraînement : pixel/255 − 0,5. */
function preparer(image) {
  const canvas = new OffscreenCanvas(COTE, COTE);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, COTE, COTE);
  const px = ctx.getImageData(0, 0, COTE, COTE).data;
  const n = COTE * COTE;
  const donnees = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    donnees[i] = px[i * 4] / 255 - 0.5;
    donnees[n + i] = px[i * 4 + 1] / 255 - 0.5;
    donnees[2 * n + i] = px[i * 4 + 2] / 255 - 0.5;
  }
  return new ort.Tensor('float32', donnees, [1, 3, COTE, COTE]);
}

/* Nettoyage du masque : on ne garde que l'objet principal (et les gros morceaux),
   on supprime les petites taches parasites, puis on adoucit le bord. */
export function nettoyerMasque(sortie, cote = COTE) {
  const n = cote * cote;
  // 1) Normalisation 0..1
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < n; i++) { const v = sortie[i]; if (v < min) min = v; if (v > max) max = v; }
  const ecart = max - min || 1;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = (sortie[i] - min) / ecart;

  // 2) Zones connexes au-dessus de 0,5 ; on garde celles d'au moins 5 % de la plus grande
  const etiquette = new Int32Array(n);
  const tailles = [0];
  const pile = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (a[i] < 0.5 || etiquette[i]) continue;
    const num = tailles.length;
    let haut = 0, taille = 0;
    pile[haut++] = i; etiquette[i] = num;
    while (haut) {
      const p = pile[--haut]; taille++;
      const x = p % cote, y = (p / cote) | 0;
      if (x > 0 && !etiquette[p - 1] && a[p - 1] >= 0.5) { etiquette[p - 1] = num; pile[haut++] = p - 1; }
      if (x < cote - 1 && !etiquette[p + 1] && a[p + 1] >= 0.5) { etiquette[p + 1] = num; pile[haut++] = p + 1; }
      if (y > 0 && !etiquette[p - cote] && a[p - cote] >= 0.5) { etiquette[p - cote] = num; pile[haut++] = p - cote; }
      if (y < cote - 1 && !etiquette[p + cote] && a[p + cote] >= 0.5) { etiquette[p + cote] = num; pile[haut++] = p + cote; }
    }
    tailles.push(taille);
  }
  const plusGrande = Math.max(0, ...tailles);
  const garder = tailles.map((t) => t >= plusGrande * 0.05);

  // 3) Zone de bord autorisée : 6 px autour des zones gardées (pour l'adoucissement)
  const proche = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (etiquette[i] && garder[etiquette[i]]) proche[i] = 1;
  for (let passe = 0; passe < 6; passe++) {
    const copie = proche.slice();
    for (let i = 0; i < n; i++) {
      if (copie[i]) continue;
      const x = i % cote;
      if ((x > 0 && copie[i - 1]) || (x < cote - 1 && copie[i + 1]) || (i >= cote && copie[i - cote]) || (i < n - cote && copie[i + cote])) proche[i] = 1;
    }
  }

  // 4) Masque final 0..255 : bord adouci (0,2 → 0,8), taches supprimées
  const masque = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    if (!proche[i]) continue;
    const t = Math.min(1, Math.max(0, (a[i] - 0.2) / 0.6));
    masque[i] = Math.round(255 * t * t * (3 - 2 * t));
  }
  return masque;
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'detourer') return;
  const { id, image } = data;
  const signaler = (texte, avance) => self.postMessage({ type: 'etape', id, texte, avance });
  try {
    if (!session) session = await chargerModele(signaler);
    signaler('Détourage en cours…', 0.7);
    const entree = preparer(image);
    image.close?.();
    const resultat = await session.run({ [session.inputNames[0]]: entree });
    const sortie = resultat[session.outputNames[0]].data;
    signaler('Finitions…', 0.95);
    const masque = nettoyerMasque(sortie);
    self.postMessage({ type: 'fini', id, masque, taille: COTE }, [masque.buffer]);
  } catch (e) {
    self.postMessage({ type: 'erreur', id, message: e?.message || String(e) });
  }
};
