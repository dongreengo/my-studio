/* Mode « sans IA » : modèles d'annonce intelligents, par type d'objet, qui marchent hors ligne.
   Ils assemblent les infos de la fiche en un titre et une description adaptés à chaque plateforme. */

export const ETATS = ['Neuf avec étiquette', 'Neuf', 'Comme neuf', 'Très bon état', 'Bon état', 'État correct', 'Pour pièces'];

/* Types d'objets : catégorie conseillée par plateforme, vues photo conseillées, mots clés de base. */
export const TYPES = {
  vetement: { libelle: 'Vêtement', leboncoin: 'Vêtements', vinted: 'Femmes > Vêtements', mots: ['vêtement', 'mode'],
    vues: ['Face', 'Dos', 'Étiquette taille / marque', 'Matière', 'Défauts éventuels', 'Porté'] },
  chaussures: { libelle: 'Chaussures', leboncoin: 'Chaussures', vinted: 'Femmes > Chaussures', mots: ['chaussures'],
    vues: ['Profil', 'Paire de face', 'Dessus', 'Semelles', 'Étiquette pointure', 'Défauts éventuels'] },
  sac: { libelle: 'Sac / accessoire', leboncoin: 'Accessoires & bagagerie', vinted: 'Femmes > Sacs', mots: ['sac', 'accessoire'],
    vues: ['Face', 'Dos', 'Intérieur', 'Fermeture', 'Marque / numéro de série', 'Défauts éventuels'] },
  hightech: { libelle: 'High-tech / électronique', leboncoin: 'Informatique', vinted: 'Électronique', mots: ['high-tech', 'électronique'],
    vues: ['Face (allumé si possible)', 'Dos', 'Côtés / connectique', 'Étiquette / modèle', 'Accessoires inclus', 'Défauts éventuels'] },
  telephone: { libelle: 'Téléphone / tablette', leboncoin: 'Téléphones & objets connectés', vinted: 'Électronique', mots: ['smartphone', 'téléphone'],
    vues: ['Écran allumé', 'Dos', 'Côtés', 'Réglages > Batterie', 'Accessoires', 'Défauts éventuels'] },
  console: { libelle: 'Console / jeu vidéo', leboncoin: 'Consoles & jeux vidéo', vinted: 'Divertissement > Jeux vidéo et consoles', mots: ['jeu vidéo', 'console'],
    vues: ['Face', 'Dos', 'Manettes', 'Câbles', 'Jeux inclus', 'Défauts éventuels'] },
  electromenager: { libelle: 'Électroménager', leboncoin: 'Électroménager', vinted: 'Maison > Arts de la table', mots: ['électroménager'],
    vues: ['Face', 'Profil', 'Dos / plaque signalétique', 'Intérieur', 'En fonctionnement', 'Défauts éventuels'] },
  meuble: { libelle: 'Meuble', leboncoin: 'Ameublement', vinted: 'Maison > Décoration', mots: ['meuble'],
    vues: ['Face', 'Profil', 'Dessus', 'Intérieur / tiroirs', 'Dans la pièce', 'Défauts éventuels'] },
  deco: { libelle: 'Décoration / maison', leboncoin: 'Décoration', vinted: 'Maison > Décoration', mots: ['décoration', 'maison'],
    vues: ['Face', 'Profil', 'Dessous / signature', 'Détail', 'En situation', 'Défauts éventuels'] },
  jouet: { libelle: 'Jouet / jeu', leboncoin: 'Jeux & jouets', vinted: 'Enfants > Jouets', mots: ['jouet', 'jeu'],
    vues: ['Boîte', 'Contenu', 'Pièces / détails', 'Référence', 'Défauts éventuels'] },
  puericulture: { libelle: 'Puériculture', leboncoin: 'Équipement bébé', vinted: 'Enfants > Puériculture', mots: ['bébé', 'puériculture'],
    vues: ['Face', 'Profil', 'Plié', 'Étiquette / norme', 'Défauts éventuels'] },
  livre: { libelle: 'Livre / BD / média', leboncoin: 'Livres', vinted: 'Divertissement > Livres', mots: ['livre'],
    vues: ['Couverture', 'Dos / 4e de couverture', 'Tranche', 'Intérieur', 'Défauts éventuels'] },
  sport: { libelle: 'Sport / vélo', leboncoin: 'Sports & hobbies', vinted: 'Sports', mots: ['sport'],
    vues: ['Vue d’ensemble', 'Profil', 'Détails techniques', 'Marque / taille', 'Usure', 'Défauts éventuels'] },
  bricolage: { libelle: 'Outil / bricolage', leboncoin: 'Bricolage', vinted: 'Maison > Décoration', mots: ['outil', 'bricolage'],
    vues: ['Vue d’ensemble', 'Plaque signalétique', 'Accessoires / batteries', 'En fonctionnement', 'Défauts éventuels'] },
  autre: { libelle: 'Autre', leboncoin: 'Autres', vinted: 'Maison > Décoration', mots: [],
    vues: ['Face', 'Profil', 'Dos', 'Dessous', 'Étiquette / marque', 'Défauts éventuels', 'En situation'] },
};

/* Retrouve le type à partir du texte libre saisi dans la fiche (« veste », « iPhone »…). */
export function deviner(typeLibre = '') {
  const t = typeLibre.toLowerCase();
  if (TYPES[t]) return t;
  const regles = [
    [/veste|pull|robe|jean|pantalon|t-?shirt|chemise|manteau|v[eê]tement|jupe|sweat|blouson/, 'vetement'],
    [/chaussure|basket|sneaker|botte|escarpin|sandale|mocassin/, 'chaussures'],
    [/sac|portefeuille|ceinture|lunette|montre|bijou/, 'sac'],
    [/iphone|samsung|smartphone|t[ée]l[ée]phone|tablette|ipad/, 'telephone'],
    [/console|playstation|ps[345]|xbox|switch|nintendo|jeu vid/, 'console'],
    [/ordinateur|pc|portable|mac|[ée]cran|casque|enceinte|appareil photo|tv|t[ée]l[ée]vis/, 'hightech'],
    [/frigo|lave|four|micro-?onde|aspirateur|cafeti|robot|mixeur|[ée]lectrom/, 'electromenager'],
    [/table|chaise|canap|armoire|commode|buffet|lit|[ée]tag[eè]re|meuble|bureau/, 'meuble'],
    [/lampe|vase|miroir|cadre|tableau|d[ée]co|vaisselle/, 'deco'],
    [/jouet|lego|playmobil|poup|peluche|jeu de soci/, 'jouet'],
    [/poussette|si[eè]ge auto|b[ée]b[ée]|transat/, 'puericulture'],
    [/livre|bd|manga|roman|dvd|cd|vinyle/, 'livre'],
    [/v[ée]lo|trottinette|ski|raquette|fitness|sport|tente/, 'sport'],
    [/perceuse|visseuse|outil|scie|ponceuse|bricol/, 'bricolage'],
  ];
  return regles.find(([re]) => re.test(t))?.[1] || 'autre';
}

const net = (s) => String(s ?? '').trim();
const majuscule = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/* Coupe proprement au dernier mot entier avant la limite. */
export function couper(texte, max) {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max + 1);
  const i = coupe.lastIndexOf(' ');
  return (i > max * 0.6 ? coupe.slice(0, i) : texte.slice(0, max)).replace(/[\s,;:\-–]+$/, '');
}

/* Génère les textes d'une plateforme à partir de la fiche. */
export function genererSansIA(fiche, plateforme) {
  const type = TYPES[deviner(fiche.typeObjet)];
  const nom = net(fiche.objet) || net(fiche.typeObjet) || type.libelle;
  const morceaux = [majuscule(nom), net(fiche.marque), net(fiche.modele)];
  if (fiche.taille) morceaux.push(plateforme.id === 'vinted' ? `T.${net(fiche.taille).replace(/^t\.?\s*/i, '')}` : net(fiche.taille));
  if (fiche.couleur && !morceaux.join(' ').toLowerCase().includes(net(fiche.couleur).toLowerCase())) morceaux.push(net(fiche.couleur).toLowerCase());
  if (fiche.etat && plateforme.id === 'leboncoin') morceaux.push(`- ${net(fiche.etat).toLowerCase()}`);
  const titre = couper(morceaux.filter(Boolean).join(' ').replace(/\s+/g, ' '), plateforme.titreMax);

  const lignes = [];
  const intro = [majuscule(nom), fiche.marque && `de la marque ${net(fiche.marque)}`, fiche.modele && `(modèle ${net(fiche.modele)})`].filter(Boolean).join(' ');
  if (plateforme.id === 'vinted') {
    lignes.push(`${titre}`);
    lignes.push('');
    lignes.push(`${intro}${fiche.etat ? `, ${net(fiche.etat).toLowerCase()}` : ''}.`);
  } else {
    lignes.push(`Je vends ${intro.charAt(0).toLowerCase() + intro.slice(1)}${fiche.etat ? `, en ${net(fiche.etat).toLowerCase().replace(/^état /, 'état ')}` : ''}.`);
  }
  lignes.push('');
  const details = [
    fiche.taille && `Taille : ${net(fiche.taille)}`,
    fiche.dimensions && `Dimensions : ${net(fiche.dimensions)}`,
    fiche.couleur && `Couleur : ${net(fiche.couleur)}`,
    fiche.matiere && `Matière : ${net(fiche.matiere)}`,
    fiche.etat && `État : ${net(fiche.etat)}`,
  ].filter(Boolean);
  if (details.length) lignes.push(...details.map((d) => `• ${d}`), '');
  if (net(fiche.accessoires)) lignes.push(`Inclus : ${net(fiche.accessoires)}.`, '');
  lignes.push(net(fiche.defauts) ? `À noter : ${net(fiche.defauts)} (visible sur les photos).` : 'Aucun défaut notable, voir photos.');
  if (net(fiche.details)) lignes.push('', net(fiche.details));
  lignes.push('');
  if (plateforme.id === 'vinted') {
    lignes.push('Envoi rapide et soigné 📦');
    const tags = [...new Set([fiche.marque, fiche.typeObjet, ...type.mots, fiche.couleur].filter(Boolean).map((m) => `#${net(m).toLowerCase().replace(/[^a-z0-9à-ÿ]+/gi, '')}`))];
    if (tags.length) lignes.push('', tags.slice(0, 6).join(' '));
  } else {
    lignes.push('Remise en main propre possible, envoi possible.');
    lignes.push('N’hésitez pas à me contacter pour toute question.');
  }

  const motsCles = [...new Set([fiche.marque, fiche.modele, fiche.typeObjet, fiche.objet, fiche.couleur, ...type.mots].filter(Boolean).map((m) => net(m).toLowerCase()))];
  return {
    titre,
    description: couper(lignes.join('\n').replace(/\n{3,}/g, '\n\n').trim(), plateforme.descriptionMax),
    motsCles,
    categorie: type[plateforme.id] || plateforme.categories.at(-1),
  };
}
