/* Moteur de détourage : la seule porte d'entrée pour « enlever le fond » d'une photo.
   Aujourd'hui : modèle IS-Net exécuté dans le navigateur (travailleur.js), sans serveur.
   Demain : on pourra ajouter un autre moteur (serveur My Studio, autre modèle) ici, sans toucher au reste.

   detourer(blobImage, { surEtape }) → Promise<Blob>  (masque PNG 1024×1024 : blanc = objet, transparent = fond) */

let travailleur = null;
let compteur = 0;
const enAttente = new Map(); // id → { ok, ko, surEtape }

function obtenirTravailleur() {
  if (travailleur) return travailleur;
  travailleur = new Worker(new URL('./travailleur.js', import.meta.url), { type: 'module' });
  travailleur.onmessage = ({ data }) => {
    const t = enAttente.get(data.id);
    if (!t) return;
    if (data.type === 'etape') t.surEtape?.(data.texte, data.avance);
    else if (data.type === 'fini') { enAttente.delete(data.id); t.ok(data); }
    else if (data.type === 'erreur') { enAttente.delete(data.id); t.ko(new Error(data.message)); }
  };
  travailleur.onerror = (e) => {
    for (const t of enAttente.values()) t.ko(new Error(e.message || 'Le détourage a planté.'));
    enAttente.clear();
    travailleur.terminate(); travailleur = null;
  };
  return travailleur;
}

/* Les calculs passent un par un (le modèle utilise déjà tous les cœurs disponibles). */
let file = Promise.resolve();

export function detourer(blobImage, { surEtape } = {}) {
  const tache = file.then(async () => {
    const image = await createImageBitmap(blobImage);
    const id = ++compteur;
    const resultat = await new Promise((ok, ko) => {
      enAttente.set(id, { ok, ko, surEtape });
      obtenirTravailleur().postMessage({ type: 'detourer', id, image }, [image]);
    });
    return masqueVersPng(resultat.masque, resultat.taille);
  });
  file = tache.catch(() => {});
  return tache;
}

/* Masque (valeurs 0..255) → PNG blanc dont la transparence suit le masque. */
async function masqueVersPng(masque, cote) {
  const px = new Uint8ClampedArray(cote * cote * 4);
  for (let i = 0; i < masque.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255;
    px[i * 4 + 3] = masque[i];
  }
  const canvas = new OffscreenCanvas(cote, cote);
  canvas.getContext('2d').putImageData(new ImageData(px, cote, cote), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

/* Le modèle est-il déjà sur l'appareil ? (pour prévenir du téléchargement de 46 Mo) */
export async function modeleDejaTelecharge() {
  try {
    const cache = await caches.open('my-studio-modeles');
    return !!(await cache.match(new URL('../../modeles/isnet-general-use-quint8.onnx', import.meta.url).href));
  } catch { return false; }
}
