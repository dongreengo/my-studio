/* Réglages généraux de l'appli.
   La version doit être la même que dans sw.js (VERSION) : c'est elle qui force la mise à jour du cache hors ligne. */
export const APP = {
  nom: 'My Studio',
  version: '0.12.2',
  // Nom de la base IndexedDB. Ne jamais le changer : les données de l'utilisateur sont dedans.
  base: 'my-studio',
};

/* Largeur (en px) à partir de laquelle on passe en mise en page « PC » (panneaux ancrés). */
export const LARGEUR_PC = 900;
