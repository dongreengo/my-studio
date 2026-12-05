/* Petit bus d'évènements : les modules se préviennent sans se connaître.
   Exemple : le dépôt émet « objets:change », les panneaux se redessinent. */
const ecouteurs = new Map();

export function ecouter(nom, fn) {
  if (!ecouteurs.has(nom)) ecouteurs.set(nom, new Set());
  ecouteurs.get(nom).add(fn);
  return () => ecouteurs.get(nom).delete(fn); // renvoie de quoi se désabonner
}

export function emettre(nom, donnees) {
  for (const fn of ecouteurs.get(nom) || []) {
    try { fn(donnees); } catch (e) { console.error(`[bus] ${nom}`, e); }
  }
}
