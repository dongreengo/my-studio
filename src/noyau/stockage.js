/* Accès bas niveau à IndexedDB (la base de données du navigateur).
   Personne d'autre que depot.js ne devrait utiliser ce fichier :
   le jour où on ajoute des comptes et une synchronisation, seul le dépôt changera. */
import { APP } from '../config.js';

/* Migrations : une fonction par version de la base, jouées dans l'ordre.
   Pour faire évoluer la base, on AJOUTE une entrée à la fin, on ne modifie jamais les anciennes. */
const MIGRATIONS = [
  // v1 : objets à vendre, photos (fichiers), préférences
  (db) => {
    const objets = db.createObjectStore('objets', { keyPath: 'id' });
    objets.createIndex('modifie', 'modifie');
    objets.createIndex('statut', 'statut');
    const photos = db.createObjectStore('photos', { keyPath: 'id' });
    photos.createIndex('objetId', 'objetId');
    db.createObjectStore('prefs'); // clé → valeur
  },
];

let promesseDb = null;

export function ouvrir() {
  if (promesseDb) return promesseDb;
  promesseDb = new Promise((ok, ko) => {
    const req = indexedDB.open(APP.base, MIGRATIONS.length);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      for (let v = e.oldVersion; v < MIGRATIONS.length; v++) MIGRATIONS[v](db, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Si une autre fenêtre ouvre une version plus récente, on libère la base proprement.
      db.onversionchange = () => { db.close(); promesseDb = null; };
      ok(db);
    };
    req.onerror = () => ko(req.error);
    req.onblocked = () => console.warn('[stockage] base bloquée par une autre fenêtre');
  });
  return promesseDb;
}

/* Transforme une requête IndexedDB en promesse. */
const enPromesse = (req) => new Promise((ok, ko) => { req.onsuccess = () => ok(req.result); req.onerror = () => ko(req.error); });

/* Exécute fn(magasins…) dans une transaction et attend sa fin réelle (données écrites sur le disque). */
export async function transaction(noms, mode, fn) {
  const db = await ouvrir();
  const tx = db.transaction(noms, mode);
  const magasins = [].concat(noms).map((n) => tx.objectStore(n));
  const resultat = await fn(...magasins);
  await new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); tx.onabort = () => ko(tx.error); });
  return resultat;
}

export const lireTout = (nom) => transaction(nom, 'readonly', (m) => enPromesse(m.getAll()));
export const lire = (nom, cle) => transaction(nom, 'readonly', (m) => enPromesse(m.get(cle)));
export const ecrire = (nom, valeur, cle) => transaction(nom, 'readwrite', (m) => { cle === undefined ? m.put(valeur) : m.put(valeur, cle); });
export const effacer = (nom, cle) => transaction(nom, 'readwrite', (m) => { m.delete(cle); });
export const lireParIndex = (nom, index, valeur) => transaction(nom, 'readonly', (m) => enPromesse(m.index(index).getAll(valeur)));

/* Demande au navigateur de ne pas effacer nos données quand l'espace manque. */
export async function demanderPersistance() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
