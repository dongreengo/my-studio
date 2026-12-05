/* Registre des plateformes de vente. Pour en ajouter une (eBay, Facebook Marketplace…),
   créer un fichier sur le modèle de leboncoin.js et l'ajouter à cette liste : le reste de l'appli s'adapte. */
import leboncoin from './leboncoin.js';
import vinted from './vinted.js';

export const PLATEFORMES = [leboncoin, vinted];
export const plateforme = (id) => PLATEFORMES.find((p) => p.id === id);
