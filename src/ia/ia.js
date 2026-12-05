/* Réglages IA et appel unifié.
   Modes : « sansIA » (modèles hors ligne), « copier » (copier-coller avec son IA), « cle » (clé API).
   La configuration (mode, fournisseur, modèles) est dans la préférence « ia ».
   Les clés sont dans la préférence « cles » : jamais incluses dans la sauvegarde exportée. */
import * as depot from '../noyau/depot.js';
import { emettre } from '../noyau/bus.js';
import { FOURNISSEURS } from './fournisseurs.js';

export const MODES = {
  sansIA: { libelle: 'Sans IA', aide: 'Modèles d’annonce intégrés. Marche hors ligne, gratuit.' },
  copier: { libelle: 'Copier vers mon IA', aide: 'Copie une demande toute prête, colle-la dans ChatGPT, Gemini ou Claude, puis recolle la réponse ici.' },
  cle: { libelle: 'Ma clé API', aide: 'L’appli interroge directement ton IA avec ta clé, photos comprises. La clé reste sur cet appareil.' },
};

const DEFAUT = { mode: 'sansIA', fournisseur: 'anthropic', modeles: {}, envoyerPhotos: true, nbPhotos: 3 };

export async function lireConfig() { return { ...DEFAUT, ...(await depot.lirePref('ia', {})) }; }
export async function ecrireConfig(champs) {
  const c = { ...(await lireConfig()), ...champs };
  await depot.ecrirePref('ia', c);
  emettre('ia:change', c);
  return c;
}
export async function lireCle(fournisseur) { return (await depot.lirePref('cles', {}))[fournisseur] || ''; }
export async function ecrireCle(fournisseur, cle) {
  const cles = { ...(await depot.lirePref('cles', {})) };
  if (cle) cles[fournisseur] = cle.trim(); else delete cles[fournisseur];
  await depot.ecrirePref('cles', cles);
  emettre('ia:change', await lireConfig());
}

export const fournisseur = (id) => FOURNISSEURS[id];
export const modeleDe = (config, id) => config.modeles?.[id] || FOURNISSEURS[id]?.modeleDefaut || '';

/* Appel unifié avec la configuration courante. */
export async function generer({ prompt, images, schema, signal }) {
  const config = await lireConfig();
  const f = FOURNISSEURS[config.fournisseur];
  if (!f || f.bientot) throw new Error('Choisis une IA dans Réglages.');
  const cle = await lireCle(f.id);
  if (!cle) throw new Error(`Ajoute ta clé ${f.nom} dans Réglages.`);
  if (!navigator.onLine) throw new Error('Pas de connexion internet : l’IA par clé API a besoin du réseau.');
  return f.generer({ prompt, images: config.envoyerPhotos ? images : [], schema, modele: modeleDe(config, f.id), cle, signal });
}

/* Petit test de la clé (réponse courte). */
export async function tester(id) {
  const config = await lireConfig();
  const f = FOURNISSEURS[id];
  const cle = await lireCle(id);
  if (!cle) throw new Error('Aucune clé enregistrée.');
  const t = await f.generer({ prompt: 'Réponds uniquement par le JSON {"ok": true}.', images: [], modele: modeleDe(config, id), cle });
  return String(t).slice(0, 80);
}
