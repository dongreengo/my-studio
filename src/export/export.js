/* Export : photos prêtes pour chaque plateforme (format, taille, qualité), textes de l'annonce,
   zip d'un objet ou de plusieurs (lot), et partage direct depuis le téléphone (Web Share). */
import * as depot from '../noyau/depot.js';
import { rendre, reglagesDe } from '../photos/rendu.js';
import { PLATEFORMES, plateforme } from '../plateformes/index.js';
import { creerZip } from './zip.js';
import { fmtPrix } from '../noyau/utils.js';
import * as pont from '../ui/android.js';

export const FORMATS = {
  jpg: { libelle: 'JPG', type: 'image/jpeg' },
  webp: { libelle: 'WebP', type: 'image/webp' },
  png: { libelle: 'PNG', type: 'image/png' },
};

/* Nom de fichier propre à partir d'un titre. */
export function nomFichier(texte, defaut = 'objet') {
  const n = String(texte || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40);
  return n || defaut;
}

/* Rend une photo pour une plateforme : format de la plateforme (si demandé), largeur, qualité. */
export async function photoPour(objet, photoId, platId, { format = 'jpg', formatPlateforme = true } = {}) {
  const p = plateforme(platId);
  const r = { ...reglagesDe(objet, photoId) };
  if (p && formatPlateforme) r.cadre = p.photo.cadre;
  const taille = p ? p.photo.largeur : 2048;
  const canvas = await rendre(photoId, r, { tailleMax: taille });
  const type = FORMATS[format]?.type || 'image/jpeg';
  // Un PNG/JPG n'a pas de transparence ici : le rendu a toujours un fond.
  return canvas.convertToBlob({ type, quality: p?.photo.qualite ?? 0.9 });
}

/* Texte complet d'une annonce, prêt à coller. */
export function texteAnnonce(objet, platId) {
  const t = objet.annonce?.textes?.[platId] || {};
  const p = plateforme(platId);
  return [
    `${p?.nom || platId}`,
    '',
    `TITRE : ${t.titre || objet.titre || ''}`,
    objet.prix.affiche != null ? `PRIX : ${fmtPrix(objet.prix.affiche)}` : null,
    t.categorie ? `CATÉGORIE : ${t.categorie}` : null,
    t.motsCles?.length ? `MOTS CLÉS : ${t.motsCles.join(', ')}` : null,
    '',
    'DESCRIPTION :',
    t.description || '',
  ].filter((l) => l !== null).join('\n');
}

/* Fichiers (photos + texte) d'un objet pour une plateforme. dossier = préfixe dans le zip. */
export async function fichiersObjet(objet, platId, options = {}, dossier = '', surProgression) {
  const p = plateforme(platId);
  const ext = options.format || 'jpg';
  const ids = objet.photos.slice(0, p?.photo.maxPhotos || 30);
  const base = nomFichier(objet.titre);
  const fichiers = [];
  for (const [i, pid] of ids.entries()) {
    surProgression?.(i, ids.length);
    fichiers.push({ nom: `${dossier}${base}-${String(i + 1).padStart(2, '0')}.${ext}`, contenu: await photoPour(objet, pid, platId, options) });
  }
  fichiers.push({ nom: `${dossier}annonce-${platId}.txt`, contenu: texteAnnonce(objet, platId) });
  return fichiers;
}

export async function telecharger(blob, nom) {
  if (pont.android) { if (!(await pont.enregistrer(blob, nom))) throw new Error('Enregistrement impossible.'); return; }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* Zip d'un objet : un dossier par plateforme. */
export async function zipObjet(objetId, options = {}, surProgression) {
  const o = depot.obtenirObjet(objetId);
  const fichiers = [];
  for (const p of PLATEFORMES) fichiers.push(...await fichiersObjet(o, p.id, options, `${p.id}/`, surProgression));
  await telecharger(await creerZip(fichiers), `${nomFichier(o.titre)}.zip`);
}

/* Lot : plusieurs objets d'un coup, un dossier par objet puis par plateforme. */
export async function zipLot(ids, options = {}, surProgression) {
  const fichiers = [];
  const noms = new Set();
  for (const [i, id] of ids.entries()) {
    surProgression?.(i, ids.length);
    const o = depot.obtenirObjet(id);
    if (!o) continue;
    let dossier = nomFichier(o.titre, `objet-${i + 1}`);
    while (noms.has(dossier)) dossier += '-bis';
    noms.add(dossier);
    for (const p of PLATEFORMES) fichiers.push(...await fichiersObjet(o, p.id, options, `${dossier}/${p.id}/`));
  }
  const jour = new Date().toISOString().slice(0, 10);
  await telecharger(await creerZip(fichiers), `my-studio-lot-${jour}.zip`);
}

/* Téléchargement direct des photos d'une plateforme (sans zip), utile sur téléphone. */
export async function telechargerPhotos(objetId, platId, options = {}) {
  const o = depot.obtenirObjet(objetId);
  const fichiers = (await fichiersObjet(o, platId, options)).filter((f) => !f.nom.endsWith('.txt'));
  for (const f of fichiers) { await telecharger(f.contenu, f.nom); if (!pont.android) await new Promise((r) => setTimeout(r, 250)); }
  return fichiers.length;
}

/* Partage natif (Android : Leboncoin, Vinted, WhatsApp…) avec les photos et le texte. */
export function partageDisponible() {
  return !!pont.android || typeof navigator.canShare === 'function';
}
export async function partager(objetId, platId, options = {}) {
  const o = depot.obtenirObjet(objetId);
  const fichiers = (await fichiersObjet(o, platId, options)).filter((f) => !f.nom.endsWith('.txt'));
  const files = fichiers.map((f) => new File([f.contenu], f.nom.split('/').pop(), { type: f.contenu.type }));
  const t = o.annonce?.textes?.[platId] || {};
  const donnees = { files, title: t.titre || o.titre, text: [t.titre, t.description].filter(Boolean).join('\n\n') };
  if (pont.android) return pont.partager(files, donnees.text, donnees.title);
  if (!navigator.canShare?.(donnees)) {
    if (navigator.canShare?.({ files })) return navigator.share({ files });
    throw new Error('Le partage de photos n’est pas disponible sur ce navigateur. Utilise « Télécharger ».');
  }
  return navigator.share(donnees);
}
