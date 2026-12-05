/* Ce qu'on demande à une IA pour rédiger l'annonce, et la lecture de sa réponse.
   Le même prompt sert au mode « Copier vers mon IA » (copié-collé) et aux clés API. */
import { TYPES, deviner, couper } from './modeles.js';

/* Schéma JSON de la réponse attendue (une entrée par plateforme). */
export function schema(plateformes) {
  const annonce = {
    type: 'object',
    additionalProperties: false,
    required: ['titre', 'description', 'categorie', 'motsCles'],
    properties: {
      titre: { type: 'string' },
      description: { type: 'string' },
      categorie: { type: 'string' },
      motsCles: { type: 'array', items: { type: 'string' } },
    },
  };
  return {
    type: 'object',
    additionalProperties: false,
    required: [...plateformes.map((p) => p.id), 'prixConseille', 'remarques'],
    properties: {
      ...Object.fromEntries(plateformes.map((p) => [p.id, annonce])),
      prixConseille: {
        type: 'object', additionalProperties: false, required: ['min', 'max', 'justification'],
        properties: { min: { type: 'number' }, max: { type: 'number' }, justification: { type: 'string' } },
      },
      remarques: { type: 'string' },
    },
  };
}

const ligne = (lib, v) => (String(v ?? '').trim() ? `- ${lib} : ${String(v).trim()}` : null);

/* Construit le prompt. avecPhotos = les photos sont jointes (clé API) ; sinon on le dit. */
export function construirePrompt(fiche, plateformes, { avecPhotos = false, nbPhotos = 0 } = {}) {
  const type = TYPES[deviner(fiche.typeObjet)];
  const infos = [
    ligne('Objet', fiche.objet || fiche.titreFiche),
    ligne('Type', fiche.typeObjet || type.libelle),
    ligne('Marque', fiche.marque), ligne('Modèle', fiche.modele), ligne('État', fiche.etat),
    ligne('Taille', fiche.taille), ligne('Dimensions', fiche.dimensions), ligne('Couleur', fiche.couleur),
    ligne('Matière', fiche.matiere), ligne('Défauts', fiche.defauts), ligne('Accessoires inclus', fiche.accessoires),
    ligne('Autres détails', fiche.details),
    ligne('Prix d’achat', fiche.prixAchat != null ? `${fiche.prixAchat} €` : ''),
    ligne('Prix souhaité', fiche.prixSouhaite != null ? `${fiche.prixSouhaite} €` : ''),
  ].filter(Boolean);

  const regles = plateformes.map((p) => [
    `## ${p.nom} (clé JSON « ${p.id} »)`,
    `- Titre : ${p.titreMax} caractères maximum.`,
    `- Description : ${p.descriptionMax} caractères maximum.`,
    `- Ton : ${p.ton}.`,
    ...p.conseils.map((c) => `- ${c}`),
    `- Catégorie : choisis la plus proche parmi : ${p.categories.join(' ; ')}.`,
  ].join('\n')).join('\n\n');

  return `Tu es un vendeur expérimenté sur les sites d'occasion français. Rédige des annonces prêtes à publier pour l'objet ci-dessous.

# L'objet
${infos.join('\n') || '- (peu d’informations : déduis ce que tu peux des photos, sans inventer)'}
${avecPhotos ? `\n${nbPhotos} photo${nbPhotos > 1 ? 's' : ''} de l'objet ${nbPhotos > 1 ? 'sont jointes' : 'est jointe'} : sers-t'en pour la marque, le modèle, la couleur et l'état.` : ''}

# Règles générales
- Écris en français naturel, honnête et précis. N'invente aucune caractéristique : si une info manque, n'en parle pas.
- Mentionne clairement les défauts indiqués.
- Pas de majuscules à chaque mot, pas d'emojis dans les titres.
- Mots clés : 5 à 10 termes que les acheteurs taperaient dans la recherche.

${regles}

# Prix
Dans « prixConseille », propose une fourchette réaliste pour un objet d'occasion en France (min et max en euros) avec une justification en une phrase. Mets « remarques » à une phrase de conseil pour mieux vendre (ou chaîne vide).

# Format de la réponse
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour ni bloc de code, de cette forme :
${JSON.stringify(exemple(plateformes), null, 2)}`;
}

function exemple(plateformes) {
  return {
    ...Object.fromEntries(plateformes.map((p) => [p.id, { titre: '…', description: '…', categorie: '…', motsCles: ['…'] }])),
    prixConseille: { min: 0, max: 0, justification: '…' },
    remarques: '…',
  };
}

/* Lit la réponse d'une IA (même entourée de texte ou d'un bloc ```json). Renvoie un résultat normalisé ou lance une erreur claire. */
export function lireReponse(texte, plateformes) {
  if (texte && typeof texte === 'object') return normaliser(texte, plateformes);
  const t = String(texte ?? '').trim();
  if (!t) throw new Error('La réponse est vide.');
  let donnees = null;
  const candidats = [t, t.replace(/^```(?:json)?\s*|\s*```$/g, '')];
  const debut = t.indexOf('{'), fin = t.lastIndexOf('}');
  if (debut >= 0 && fin > debut) candidats.push(t.slice(debut, fin + 1));
  for (const c of candidats) { try { donnees = JSON.parse(c); break; } catch { /* essai suivant */ } }
  if (!donnees) throw new Error('Je ne trouve pas de JSON valide dans cette réponse. Copie bien toute la réponse de ton IA.');
  return normaliser(donnees, plateformes);
}

function normaliser(d, plateformes) {
  const res = { annonces: {}, prixConseille: null, remarques: String(d.remarques || '') };
  for (const p of plateformes) {
    const a = d[p.id] || d[p.nom] || d[p.nom.toLowerCase()];
    if (!a) continue;
    res.annonces[p.id] = {
      titre: couper(String(a.titre || a.title || '').trim(), p.titreMax),
      description: couper(String(a.description || '').trim(), p.descriptionMax),
      categorie: String(a.categorie || a.category || '').trim(),
      motsCles: (Array.isArray(a.motsCles) ? a.motsCles : String(a.motsCles || a.keywords || '').split(','))
        .map((m) => String(m).trim()).filter(Boolean).slice(0, 12),
    };
  }
  if (!Object.keys(res.annonces).length) throw new Error('La réponse ne contient aucune annonce reconnue.');
  const pc = d.prixConseille;
  if (pc && Number.isFinite(+pc.min) && Number.isFinite(+pc.max)) {
    res.prixConseille = { min: +pc.min, max: +pc.max, justification: String(pc.justification || '') };
  }
  return res;
}
