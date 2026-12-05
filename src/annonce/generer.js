/* Génération des annonces selon le mode choisi (sans IA, copier-coller, clé API)
   et enregistrement annulable dans l'objet. */
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import { PLATEFORMES } from '../plateformes/index.js';
import { genererSansIA } from './modeles.js';
import { construirePrompt, lireReponse, schema } from './prompt.js';
import * as ia from '../ia/ia.js';
import { rendre, reglagesDe } from '../photos/rendu.js';

/* Rassemble tout ce qu'on sait de l'objet pour la rédaction. */
export function ficheDe(objet) {
  const infos = objet.annonce?.infos || {};
  return {
    ...infos,
    objet: objet.titre,
    typeObjet: objet.typeObjet,
    prixAchat: objet.prix.achat,
    prixSouhaite: objet.prix.affiche,
  };
}

/* Modifie objet.annonce de façon annulable. */
export async function majAnnonce(id, champs, libelle, fusion) {
  const avant = depot.obtenirObjet(id);
  if (!avant) return;
  const ancienne = avant.annonce || {};
  const nouvelle = { ...ancienne, ...champs };
  await historique.executer({
    libelle, fusion,
    faire: () => depot.majObjet(id, { annonce: nouvelle }),
    defaire: () => depot.majObjet(id, { annonce: ancienne }),
  });
}

/* Applique un résultat (textes par plateforme + prix conseillé). */
export function appliquerResultat(id, resultat, source) {
  const o = depot.obtenirObjet(id);
  const textes = { ...(o.annonce?.textes || {}), ...resultat.annonces };
  return majAnnonce(id, {
    textes,
    prixConseille: resultat.prixConseille ?? o.annonce?.prixConseille ?? null,
    remarques: resultat.remarques ?? '',
    source, generee: Date.now(),
  }, 'Rédiger l’annonce');
}

/* Mode sans IA. */
export function genererHorsLigne(id) {
  const o = depot.obtenirObjet(id);
  const fiche = ficheDe(o);
  const annonces = Object.fromEntries(PLATEFORMES.map((p) => [p.id, genererSansIA(fiche, p)]));
  return appliquerResultat(id, { annonces, prixConseille: null, remarques: '' }, 'sansIA');
}

/* Mode copier : le texte à coller dans son IA. */
export function promptACopier(id) {
  return construirePrompt(ficheDe(depot.obtenirObjet(id)), PLATEFORMES, { avecPhotos: false })
    + '\n\n(Astuce : tu peux joindre les photos de l’objet à ce message.)';
}

/* Mode copier : on recolle la réponse. */
export function collerReponse(id, texte) {
  return appliquerResultat(id, lireReponse(texte, PLATEFORMES), 'copier');
}

/* Les premières photos, mises en forme et réduites, en base64 JPEG pour l'IA. */
async function imagesPourIA(objet, nb) {
  const res = [];
  for (const pid of objet.photos.slice(0, nb)) {
    try {
      const canvas = await rendre(pid, reglagesDe(objet, pid), { tailleMax: 1024 });
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
      const octets = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
      res.push(btoa(bin));
    } catch (e) { console.warn('[annonce] photo ignorée', e); }
  }
  return res;
}

/* Mode clé API. */
export async function genererAvecIA(id, { signal } = {}) {
  const o = depot.obtenirObjet(id);
  const config = await ia.lireConfig();
  const images = config.envoyerPhotos ? await imagesPourIA(o, config.nbPhotos || 3) : [];
  const prompt = construirePrompt(ficheDe(o), PLATEFORMES, { avecPhotos: images.length > 0, nbPhotos: images.length });
  const texte = await ia.generer({ prompt, images, schema: schema(PLATEFORMES), signal });
  return appliquerResultat(id, lireReponse(texte, PLATEFORMES), config.fournisseur);
}

/* Copie dans le presse-papiers (avec repli pour les vieux navigateurs). */
export async function copier(texte) {
  if (window.MyStudioAndroid) { window.MyStudioAndroid.copyText(texte); return true; }
  try { await navigator.clipboard.writeText(texte); return true; } catch {
    const zone = Object.assign(document.createElement('textarea'), { value: texte });
    zone.style.cssText = 'position:fixed;opacity:0';
    document.body.append(zone); zone.select();
    const ok = document.execCommand('copy'); zone.remove();
    return ok;
  }
}

/* Réponses types aux acheteurs (modifiables, gardées dans les préférences). */
export const REPONSES_DEFAUT = [
  { titre: 'Toujours disponible', texte: 'Bonjour, oui il est toujours disponible ! N’hésitez pas si vous avez des questions.' },
  { titre: 'Prix ferme', texte: 'Bonjour, merci pour votre message. Le prix de {prix} est déjà au plus juste, je préfère le garder ferme.' },
  { titre: 'Contre-offre', texte: 'Bonjour, merci pour votre offre. Je peux vous le laisser à {prix}, si cela vous convient.' },
  { titre: 'Envoi', texte: 'Bonjour, l’envoi est possible. Je l’expédie sous 48 h, bien protégé.' },
  { titre: 'Remise en main propre', texte: 'Bonjour, la remise en main propre est possible. Quand seriez-vous disponible ?' },
  { titre: 'Réservé', texte: 'Bonjour, il est réservé pour le moment. Je vous recontacte s’il se libère.' },
  { titre: 'Vendu', texte: 'Bonjour, désolé, il vient d’être vendu. Merci de votre intérêt !' },
];
export async function lireReponses() { return (await depot.lirePref('reponsesTypes', null)) || REPONSES_DEFAUT; }
export const ecrireReponses = (liste) => depot.ecrirePref('reponsesTypes', liste);
export function remplirReponse(texte, objet) {
  const prix = objet.prix.affiche != null ? `${String(objet.prix.affiche).replace('.', ',')} €` : '[prix]';
  return texte.replaceAll('{prix}', prix).replaceAll('{titre}', objet.titre || 'l’objet');
}
