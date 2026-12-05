/* Vinted : ce qu'il faut savoir pour rédiger et exporter une annonce.
   Titre : coupé au-delà de 50 caractères. Description : limite non publiée, valeur prudente. */
export default {
  id: 'vinted',
  nom: 'Vinted',
  couleur: '#09b1ba',
  titreMax: 50,
  descriptionMax: 2000,
  ton: 'convivial et direct, tutoiement possible, phrases courtes, quelques hashtags pertinents en fin de description',
  conseils: [
    'Titre : marque + type d’article + taille/couleur. Répéter les mots clés au début de la description.',
    'Description : état, taille et mesures, matière, défauts éventuels, envoi rapide soigné.',
  ],
  champs: ['titre', 'description', 'categorie', 'marque', 'taille', 'etat', 'couleur', 'prix'],
  categories: [
    'Femmes > Vêtements', 'Femmes > Chaussures', 'Femmes > Sacs', 'Femmes > Accessoires',
    'Hommes > Vêtements', 'Hommes > Chaussures', 'Hommes > Accessoires',
    'Enfants > Vêtements', 'Enfants > Jouets', 'Enfants > Puériculture',
    'Maison > Décoration', 'Maison > Linge de maison', 'Maison > Arts de la table',
    'Divertissement > Jeux vidéo et consoles', 'Divertissement > Livres', 'Divertissement > Musique et vidéo',
    'Électronique', 'Animaux', 'Sports',
  ],
  // États proposés par Vinted
  etats: ['Neuf avec étiquette', 'Neuf sans étiquette', 'Très bon état', 'Bon état', 'Satisfaisant'],
  // Photos : format portrait 3:4
  photo: { cadre: '3:4', largeur: 1200, qualite: 0.86, maxPhotos: 20 },
};
