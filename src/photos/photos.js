/* Photos d'un objet : import (galerie, appareil photo, glisser-déposer, coller), ordre, couverture, suppression.
   Toutes les actions passent par l'historique : on peut les annuler.

   À l'import, chaque photo est :
   - remise dans le bon sens (orientation EXIF du téléphone) ;
   - réduite à 2560 px maximum (largement assez pour Leboncoin / Vinted, et 4 à 10 fois plus léger) ;
   - accompagnée d'une vignette de 400 px pour les listes. */
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import { uid } from '../noyau/utils.js';

export const TAILLE_MAX = 2560;
export const TAILLE_VIGNETTE = 400;
export const MAX_PHOTOS = 30;

/* ---------- Adresses d'affichage (blob:) gardées en mémoire ---------- */
const urls = new Map(); // `${id}:${sorte}` → adresse

/* Renvoie une adresse affichable pour la photo (sorte = 'vignette' ou 'image'). */
export async function urlPhoto(id, sorte = 'vignette') {
  const cle = `${id}:${sorte}`;
  if (urls.has(cle)) return urls.get(cle);
  const p = await depot.lirePhoto(id);
  if (!p) return null;
  const url = URL.createObjectURL(p[sorte] || p.image);
  urls.set(cle, url);
  return url;
}

/* ---------- Traitement d'une image ---------- */

/* Formats que le navigateur sait lire. Les photos HEIC d'iPhone ne passent pas dans Chrome. */
export function estImage(fichier) {
  return fichier && /^image\/(jpeg|png|webp|gif|bmp|avif)$/i.test(fichier.type);
}

async function decoder(fichier) {
  // imageOrientation 'from-image' : applique la rotation enregistrée par le téléphone.
  return createImageBitmap(fichier, { imageOrientation: 'from-image' });
}

function versCanvas(bitmap, tailleMax) {
  const k = Math.min(1, tailleMax / Math.max(bitmap.width, bitmap.height));
  const l = Math.max(1, Math.round(bitmap.width * k));
  const ht = Math.max(1, Math.round(bitmap.height * k));
  const canvas = new OffscreenCanvas(l, ht);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, l, ht);
  return canvas;
}

/* PNG/WebP gardent leur transparence (objet déjà détouré) ; le reste passe en JPEG. */
async function encoder(canvas, typeSource, qualite) {
  const transparent = /png|webp/i.test(typeSource);
  return canvas.convertToBlob({ type: transparent ? 'image/png' : 'image/jpeg', quality: qualite });
}

export async function preparerPhoto(fichier, objetId) {
  const bitmap = await decoder(fichier);
  try {
    const grand = versCanvas(bitmap, TAILLE_MAX);
    const petit = versCanvas(bitmap, TAILLE_VIGNETTE);
    const [image, vignette] = await Promise.all([
      encoder(grand, fichier.type, 0.92),
      petit.convertToBlob({ type: 'image/jpeg', quality: 0.8 }),
    ]);
    return {
      id: uid(), objetId, cree: Date.now(), nom: fichier.name || 'photo',
      largeur: grand.width, hauteur: grand.height, image, vignette,
    };
  } finally { bitmap.close(); }
}

/* ---------- Actions (annulables) ---------- */

/* Ajoute des fichiers à un objet. Renvoie { ajoutees, refusees }. */
export async function ajouterFichiers(objetId, fichiers, { surProgression } = {}) {
  const objet = depot.obtenirObjet(objetId);
  if (!objet) return { ajoutees: 0, refusees: [] };
  const place = MAX_PHOTOS - objet.photos.length;
  const refusees = [];
  const images = [];
  for (const f of fichiers) (estImage(f) ? images : refusees).push(f);
  const aTraiter = images.slice(0, Math.max(0, place));
  const enTrop = images.length - aTraiter.length;

  const nouvelles = [];
  for (const [i, f] of aTraiter.entries()) {
    surProgression?.(i, aTraiter.length);
    try { nouvelles.push(await preparerPhoto(f, objetId)); }
    catch (e) { console.warn('[photos] illisible', f.name, e); refusees.push(f); }
  }
  if (nouvelles.length) {
    await depot.ajouterPhotos(nouvelles);
    const ids = nouvelles.map((p) => p.id);
    const avant = { photos: objet.photos, couverture: objet.couverture };
    await historique.executer({
      libelle: nouvelles.length > 1 ? `Ajouter ${nouvelles.length} photos` : 'Ajouter une photo',
      faire: () => {
        const o = depot.obtenirObjet(objetId);
        return depot.majObjet(objetId, { photos: [...o.photos.filter((x) => !ids.includes(x)), ...ids], couverture: o.couverture ?? ids[0] });
      },
      defaire: () => depot.majObjet(objetId, avant),
    });
  }
  return { ajoutees: nouvelles.length, refusees, enTrop };
}

async function modifierPhotos(objetId, champs, libelle) {
  const o = depot.obtenirObjet(objetId);
  if (!o) return;
  const avant = { photos: o.photos, couverture: o.couverture };
  await historique.executer({
    libelle,
    faire: () => depot.majObjet(objetId, champs),
    defaire: () => depot.majObjet(objetId, avant),
  });
}

export function definirCouverture(objetId, photoId) {
  return modifierPhotos(objetId, { couverture: photoId }, 'Choisir la couverture');
}

/* Déplace une photo à une nouvelle position dans la liste. */
export function deplacerPhoto(objetId, photoId, nouvellePosition) {
  const o = depot.obtenirObjet(objetId);
  const liste = o.photos.filter((x) => x !== photoId);
  const pos = Math.max(0, Math.min(liste.length, nouvellePosition));
  liste.splice(pos, 0, photoId);
  if (liste.join() === o.photos.join()) return Promise.resolve();
  return modifierPhotos(objetId, { photos: liste }, 'Réorganiser les photos');
}

/* Retire une photo de l'objet. Le fichier reste en base jusqu'au prochain démarrage (pour « Annuler »). */
export function supprimerPhoto(objetId, photoId) {
  const o = depot.obtenirObjet(objetId);
  const liste = o.photos.filter((x) => x !== photoId);
  const couverture = o.couverture === photoId ? (liste[0] ?? null) : o.couverture;
  return modifierPhotos(objetId, { photos: liste, couverture }, 'Supprimer la photo');
}

/* Photo de couverture d'un objet (ou la première, à défaut). */
export function idCouverture(objet) {
  if (!objet?.photos.length) return null;
  return objet.photos.includes(objet.couverture) ? objet.couverture : objet.photos[0];
}

/* ---------- Réglages de rendu (détourage, fond, retouches…) ---------- */

/* Modifie la recette d'une photo, de façon annulable. fusion : regroupe les mouvements d'un même curseur. */
export async function modifierReglages(objetId, photoId, champs, libelle = 'Réglage photo', fusion) {
  const o = depot.obtenirObjet(objetId);
  if (!o) return;
  const avant = o.reglagesPhotos || {};
  const apres = { ...avant, [photoId]: { ...(avant[photoId] || {}), ...champs } };
  await historique.executer({
    libelle, fusion: fusion ? `${objetId}:${photoId}:${fusion}` : undefined,
    faire: () => depot.majObjet(objetId, { reglagesPhotos: apres }),
    defaire: () => depot.majObjet(objetId, { reglagesPhotos: avant }),
  });
}

/* Traitement par lot : copie les réglages d'une photo sur toutes les autres photos de l'objet.
   Le détourage n'est copié que sur les photos qui ont déjà leur masque (les autres : detourerToutes). */
export async function appliquerATous(objetId, photoId, avecMasque = new Set()) {
  const o = depot.obtenirObjet(objetId);
  if (!o) return;
  // Ce qui est propre à chaque photo (loupe sur un défaut, cotes, version du masque) n'est pas recopié
  const PROPRES = ['final', 'loupe', 'loupes', 'calques', 'calquesV', 'dimL', 'dimH', 'masqueV', 'recadre', 'rot90', 'redresser', 'miroirH', 'miroirV'];
  const modele = Object.fromEntries(Object.entries(o.reglagesPhotos?.[photoId] || {}).filter(([k]) => !PROPRES.includes(k)));
  const avant = o.reglagesPhotos || {};
  const apres = { ...avant };
  for (const id of o.photos) {
    if (id === photoId) continue;
    const propres = Object.fromEntries(PROPRES.filter((k) => avant[id]?.[k] !== undefined).map((k) => [k, avant[id][k]]));
    const r = { ...modele, ...propres };
    if (r.detoure && !avecMasque.has(id)) r.detoure = false;
    apres[id] = r;
  }
  await historique.executer({
    libelle: 'Appliquer à toutes les photos',
    faire: () => depot.majObjet(objetId, { reglagesPhotos: apres }),
    defaire: () => depot.majObjet(objetId, { reglagesPhotos: avant }),
  });
}
