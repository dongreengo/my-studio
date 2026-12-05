/* Dépôt de données : la SEULE porte d'entrée vers les données de l'appli.
   Aujourd'hui tout est dans IndexedDB, sur l'appareil.
   Demain (comptes, synchronisation), on ajoutera ici l'envoi vers le serveur sans toucher aux écrans.

   Les objets sont gardés en mémoire (cache) pour un affichage instantané ;
   chaque modification est écrite tout de suite sur l'appareil (sauvegarde automatique). */
import * as stockage from './stockage.js';
import { emettre } from './bus.js';
import { uid, cloner } from './utils.js';

export const STATUTS = {
  brouillon: { libelle: 'Brouillon', couleur: 'var(--st-brouillon)' },
  enLigne:   { libelle: 'En ligne',  couleur: 'var(--st-enligne)' },
  reserve:   { libelle: 'Réservé',   couleur: 'var(--st-reserve)' },
  vendu:     { libelle: 'Vendu',     couleur: 'var(--st-vendu)' },
  retire:    { libelle: 'Retiré',    couleur: 'var(--st-retire)' },
};

/* Modèle d'un objet à vendre. VERSION_OBJET augmente si la forme change (voir normaliser). */
const VERSION_OBJET = 1;
export function nouvelObjet(champs = {}) {
  const maintenant = Date.now();
  return normaliser({
    id: uid(),
    cree: maintenant,
    modifie: maintenant,
    titre: '',
    statut: 'brouillon',
    typeObjet: '',
    notes: '',
    prix: { achat: null, affiche: null, vendu: null },
    plateformes: [],             // ex. ['leboncoin', 'vinted']
    dates: { enLigne: null, vendu: null },
    photos: [],                  // identifiants des photos, dans l'ordre choisi
    couverture: null,            // identifiant de la photo de couverture
    reglagesPhotos: {},          // recette de chaque photo (détourage, fond, retouches…), voir photos/rendu.js
    annonce: {},                 // fiche d'annonce + textes générés par plateforme
    ...champs,
  });
}

/* Complète un objet venant d'une ancienne version ou d'un import (champs manquants). */
function normaliser(o) {
  const base = {
    titre: '', statut: 'brouillon', typeObjet: '', notes: '', plateformes: [], photos: [], couverture: null, annonce: {}, reglagesPhotos: {},
  };
  const r = { ...base, ...o };
  r.prix = { achat: null, affiche: null, vendu: null, ...(o.prix || {}) };
  r.dates = { enLigne: null, vendu: null, ...(o.dates || {}) };
  if (!STATUTS[r.statut]) r.statut = 'brouillon';
  r.v = VERSION_OBJET;
  return r;
}

/* ---------- État en mémoire ---------- */
let objets = new Map();
let pret = null;
let ecrituresEnCours = 0;

function signalerSauvegarde(etat) { emettre('sauvegarde:etat', etat); }

/* Toutes les écritures passent par ici : on suit leur état pour l'indicateur « Enregistré ». */
async function ecrireSur(fn) {
  ecrituresEnCours++;
  signalerSauvegarde('enCours');
  try {
    await fn();
    if (--ecrituresEnCours === 0) signalerSauvegarde('ok');
  } catch (e) {
    ecrituresEnCours--;
    console.error('[depot] écriture impossible', e);
    signalerSauvegarde('erreur');
    throw e;
  }
}

export function demarrer() {
  if (!pret) {
    pret = (async () => {
      const tous = await stockage.lireTout('objets');
      objets = new Map(tous.map((o) => [o.id, normaliser(o)]));
      stockage.demanderPersistance();
      purgerPhotosOrphelines().catch((e) => console.warn('[depot] nettoyage des photos', e));
    })();
  }
  return pret;
}

/* ---------- Objets ---------- */

/* Liste triée : les plus récemment modifiés d'abord. Renvoie des copies (on ne modifie pas le cache par erreur). */
export function listerObjets() {
  return [...objets.values()].sort((a, b) => b.modifie - a.modifie).map(cloner);
}

export function obtenirObjet(id) { return cloner(objets.get(id)) || null; }

export async function enregistrerObjet(objet, { toucher = true } = {}) {
  const o = normaliser(cloner(objet));
  if (toucher) o.modifie = Date.now();
  objets.set(o.id, o);
  emettre('objets:change', { id: o.id });
  await ecrireSur(() => stockage.ecrire('objets', o));
  return cloner(o);
}

export async function creerObjet(champs) { return enregistrerObjet(nouvelObjet(champs), { toucher: false }); }

/* Modifie quelques champs d'un objet. Renvoie l'objet AVANT modification (utile pour annuler). */
export async function majObjet(id, champs) {
  const avant = objets.get(id);
  if (!avant) return null;
  await enregistrerObjet({ ...avant, ...champs });
  return cloner(avant);
}

export async function supprimerObjet(id) {
  const avant = objets.get(id);
  if (!avant) return null;
  objets.delete(id);
  emettre('objets:change', { id, supprime: true });
  await ecrireSur(() => stockage.effacer('objets', id));
  return cloner(avant);
}

/* Remet un objet tel quel (annulation d'une suppression), sans changer sa date. */
export async function restaurerObjet(objet) { return enregistrerObjet(objet, { toucher: false }); }

/* ---------- Photos ----------
   Une photo = { id, objetId, cree, nom, largeur, hauteur, image (Blob), vignette (Blob) }.
   L'ordre et la couverture sont rangés dans l'objet (objet.photos, objet.couverture). */
export async function ajouterPhotos(enregistrements) {
  await ecrireSur(() => stockage.transaction('photos', 'readwrite', (m) => { for (const p of enregistrements) m.put(p); }));
}
export const lirePhoto = (id) => stockage.lire('photos', id);

/* Ajoute ou remplace des champs d'une photo (ex. le masque de détourage). */
export async function majPhoto(id, champs) {
  const p = await stockage.lire('photos', id);
  if (!p) return null;
  const nouvelle = { ...p, ...champs };
  await ecrireSur(() => stockage.ecrire('photos', nouvelle));
  return nouvelle;
}

/* Efface les photos qui ne sont plus rattachées à aucun objet.
   On ne le fait qu'au démarrage : pendant la session, elles servent encore à « Annuler ». */
async function purgerPhotosOrphelines() {
  const utilisees = new Set([...objets.values()].flatMap((o) => o.photos));
  const ids = await stockage.transaction('photos', 'readonly', (m) => new Promise((ok, ko) => {
    const r = m.getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  }));
  const orphelines = ids.filter((id) => !utilisees.has(id));
  if (orphelines.length) await stockage.transaction('photos', 'readwrite', (m) => { for (const id of orphelines) m.delete(id); });
  return orphelines.length;
}

/* ---------- Préférences (thème, disposition des panneaux…) ---------- */
export async function lirePref(cle, defaut = null) {
  try { const v = await stockage.lire('prefs', cle); return v === undefined ? defaut : v; } catch { return defaut; }
}
export async function ecrirePref(cle, valeur) {
  await ecrireSur(() => stockage.ecrire('prefs', valeur, cle));
}

/* ---------- Sauvegarde complète (changement d'appareil) ----------
   Étape 0 : objets + préférences en JSON. Les photos seront ajoutées à l'étape 1 (fichier .zip). */
export const FORMAT_EXPORT = 'my-studio-sauvegarde';
const PREF_SECRETE = 'cles'; // clés API : exclues des sauvegardes

export async function exporterTout() {
  const prefs = {};
  await stockage.transaction('prefs', 'readonly', (m) => new Promise((ok) => {
    const req = m.openCursor();
    req.onsuccess = () => { const c = req.result; if (!c) return ok(); prefs[c.key] = c.value; c.continue(); };
  }));
  delete prefs[PREF_SECRETE]; // les clés API ne quittent jamais l'appareil
  return { format: FORMAT_EXPORT, version: 1, exporteLe: new Date().toISOString(), objets: listerObjets(), prefs };
}

/* Remplace toutes les données par celles du fichier. */
export async function importerTout(donnees) {
  if (!donnees || donnees.format !== FORMAT_EXPORT || !Array.isArray(donnees.objets)) {
    throw new Error('Ce fichier n’est pas une sauvegarde My Studio.');
  }
  const nouveaux = donnees.objets.map(normaliser);
  await ecrireSur(() => stockage.transaction(['objets', 'prefs'], 'readwrite', (mo, mp) => {
    mo.clear();
    for (const o of nouveaux) mo.put(o);
    for (const [k, v] of Object.entries(donnees.prefs || {})) if (k !== PREF_SECRETE) mp.put(v, k);
  }));
  objets = new Map(nouveaux.map((o) => [o.id, o]));
  emettre('objets:change', { tout: true });
  return nouveaux.length;
}

/* ---------- Sauvegarde complète (avec photos) ---------- */
export const toutesLesPhotos = () => stockage.lireTout('photos');

/* Remplace toutes les photos (restauration d'une sauvegarde complète). */
export async function remplacerPhotos(enregistrements) {
  await ecrireSur(() => stockage.transaction('photos', 'readwrite', (m) => { m.clear(); for (const p of enregistrements) m.put(p); }));
}
