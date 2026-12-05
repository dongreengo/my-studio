/* Leboncoin : ce qu'il faut savoir pour rédiger et exporter une annonce.
   Les limites de caractères ne sont pas publiées officiellement : valeurs prudentes, à ajuster ici si besoin. */
export default {
  id: 'leboncoin',
  nom: 'Leboncoin',
  couleur: '#ec5a13',
  titreMax: 50,          // au-delà, le titre est coupé dans les résultats de recherche
  descriptionMax: 4000,
  ton: 'clair, factuel et rassurant, vouvoiement ou tournure neutre ; préciser remise en main propre et/ou envoi',
  conseils: [
    'Titre : objet + marque + modèle + état, sans majuscules ni emojis.',
    'Description : état réel, défauts, dimensions, ce qui est inclus, modalités (main propre / envoi).',
  ],
  champs: ['titre', 'description', 'categorie', 'prix', 'etat'],
  categories: [
    'Électroménager', 'Ameublement', 'Décoration', 'Linge de maison', 'Bricolage', 'Jardinage',
    'Informatique', 'Téléphones & objets connectés', 'Image & son', 'Consoles & jeux vidéo',
    'Vêtements', 'Chaussures', 'Accessoires & bagagerie', 'Montres & bijoux', 'Équipement bébé', 'Jeux & jouets',
    'Vélos', 'Sports & hobbies', 'Instruments de musique', 'Livres', 'CD - Musique', 'DVD - Films',
    'Collection', 'Vins & gastronomie', 'Équipement auto', 'Équipement moto', 'Autres',
  ],
  // Photos : format paysage 4:3, 1600 px suffisent
  photo: { cadre: '4:3', largeur: 1600, qualite: 0.86, maxPhotos: 10 },
};
