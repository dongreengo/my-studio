/* Sauvegarde complète en .zip : données (objets, annonces, réglages) + toutes les photos et détourages.
   Les clés API ne sont jamais incluses. Restauration : remplace tout le contenu de l'appareil. */
import * as depot from '../noyau/depot.js';
import { creerZip, lireZip } from './zip.js';

const CHAMPS_BLOB = ['image', 'vignette', 'masque'];

export async function creerSauvegardeComplete(surProgression) {
  const donnees = await depot.exporterTout();
  const photos = await depot.toutesLesPhotos();
  const utilisees = new Set(donnees.objets.flatMap((o) => o.photos));
  const fichiers = [];
  const index = [];
  for (const [i, p] of photos.filter((x) => utilisees.has(x.id)).entries()) {
    surProgression?.(i, utilisees.size);
    const meta = { ...p };
    for (const c of CHAMPS_BLOB) {
      if (p[c] instanceof Blob) {
        fichiers.push({ nom: `photos/${p.id}-${c}`, contenu: p[c] });
        meta[c] = { type: p[c].type };
      } else delete meta[c];
    }
    index.push(meta);
  }
  fichiers.unshift(
    { nom: 'my-studio.json', contenu: JSON.stringify(donnees) },
    { nom: 'photos/index.json', contenu: JSON.stringify(index) },
    { nom: 'LISEZMOI.txt', contenu: 'Sauvegarde complète My Studio. Pour la restaurer : My Studio > Réglages > Restaurer, puis choisis ce fichier .zip.' });
  return creerZip(fichiers);
}

export async function restaurerSauvegardeComplete(blob) {
  const fichiers = await lireZip(blob);
  const texte = (nom) => { const o = fichiers.get(nom); if (!o) throw new Error('Ce zip n’est pas une sauvegarde My Studio.'); return new TextDecoder().decode(o); };
  const donnees = JSON.parse(texte('my-studio.json'));
  const index = JSON.parse(texte('photos/index.json'));
  const photos = index.map((meta) => {
    const p = { ...meta };
    for (const c of CHAMPS_BLOB) {
      const octets = fichiers.get(`photos/${meta.id}-${c}`);
      if (meta[c] && octets) p[c] = new Blob([octets], { type: meta[c].type }); else delete p[c];
    }
    return p;
  });
  if (!donnees || donnees.format !== depot.FORMAT_EXPORT) throw new Error('Ce zip n’est pas une sauvegarde My Studio.');
  await depot.remplacerPhotos(photos);
  return depot.importerTout(donnees);
}
