/* Actions de détourage pour l'interface : calcule le masque si besoin (une seule fois par photo),
   puis active le détourage dans la recette de la photo (annulable). */
import * as depot from '../noyau/depot.js';
import { emettre } from '../noyau/bus.js';
import * as historique from '../noyau/historique.js';
import { detourer } from './moteur.js';
import { modifierReglages } from '../photos/photos.js';
import { oublierMasque } from '../photos/rendu.js';

const enCours = new Set();
export const estEnCours = (photoId) => enCours.has(photoId);

/* Calcule et enregistre le masque d'une photo s'il n'existe pas encore. Renvoie true si le masque est prêt. */
export async function assurerMasque(photoId) {
  const p = await depot.lirePhoto(photoId);
  if (!p) return false;
  if (p.masque) return true;
  enCours.add(photoId);
  emettre('detourage:etat', { photoId, enCours: true, texte: 'Démarrage du détourage…', avance: 0 });
  try {
    const masque = await detourer(p.image, {
      surEtape: (texte, avance) => emettre('detourage:etat', { photoId, enCours: true, texte, avance }),
    });
    await depot.majPhoto(photoId, { masque });
    oublierMasque(photoId);
    return true;
  } finally {
    enCours.delete(photoId);
    emettre('detourage:etat', { photoId, enCours: false });
  }
}

export async function detourerPhoto(objetId, photoId) {
  if (!(await assurerMasque(photoId))) return;
  await modifierReglages(objetId, photoId, { detoure: true }, 'Enlever le fond');
}

export function remettreFond(objetId, photoId) {
  return modifierReglages(objetId, photoId, { detoure: false }, 'Remettre le fond d’origine');
}

/* Détoure toutes les photos de l'objet, une par une. surAvance(i, n) pour la progression. */
export async function detourerToutes(objetId, surAvance) {
  const o = depot.obtenirObjet(objetId);
  if (!o) return 0;
  let n = 0;
  for (const [i, id] of o.photos.entries()) {
    surAvance?.(i, o.photos.length);
    if (await assurerMasque(id)) n++;
  }
  const actuel = depot.obtenirObjet(objetId);
  const avant = actuel.reglagesPhotos || {};
  const apres = { ...avant };
  for (const id of actuel.photos) apres[id] = { ...(avant[id] || {}), detoure: true };
  await historique.executer({
    libelle: 'Enlever le fond de toutes les photos',
    faire: () => depot.majObjet(objetId, { reglagesPhotos: apres }),
    defaire: () => depot.majObjet(objetId, { reglagesPhotos: avant }),
  });
  return n;
}

/* Refait le détourage automatique à partir de zéro (remplace un masque retouché à la main ; annulable). */
export async function refaireAuto(objetId, photoId) {
  const p = await depot.lirePhoto(photoId);
  if (!p) return;
  enCours.add(photoId);
  emettre('detourage:etat', { photoId, enCours: true, texte: 'Nouveau détourage…', avance: 0 });
  try {
    const masque = await detourer(p.image, { surEtape: (texte, avance) => emettre('detourage:etat', { photoId, enCours: true, texte, avance }) });
    const { enregistrerMasque } = await import('./editeur.js');
    await enregistrerMasque(objetId, photoId, masque, 'Refaire le détourage auto');
  } finally {
    enCours.delete(photoId);
    emettre('detourage:etat', { photoId, enCours: false });
  }
}
