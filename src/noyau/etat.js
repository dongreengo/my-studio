/* État de l'interface partagé entre les panneaux : quel objet est ouvert, quelle photo est sélectionnée. */
import { emettre } from './bus.js';
import * as depot from './depot.js';

let objetCourant = null;
let photoCourante = null;

export function objetCourantId() { return objetCourant; }

export function choisirObjet(id) {
  if (id === objetCourant) return;
  objetCourant = id;
  photoCourante = null;
  depot.ecrirePref('dernierObjet', id);
  emettre('selection:change', id);
}

/* Photo sélectionnée dans l'objet ouvert (la première si aucune n'est choisie ou si elle a disparu). */
export function photoCouranteId() {
  const o = objetCourant ? depot.obtenirObjet(objetCourant) : null;
  if (!o?.photos.length) return null;
  return o.photos.includes(photoCourante) ? photoCourante : o.photos[0];
}

export function choisirPhoto(id) {
  if (id === photoCourante) return;
  photoCourante = id;
  emettre('photo:change', id);
}

/* Au démarrage : on rouvre le dernier objet consulté, s'il existe encore. */
export async function demarrer() {
  const dernier = await depot.lirePref('dernierObjet', null);
  objetCourant = dernier && depot.obtenirObjet(dernier) ? dernier : (depot.listerObjets()[0]?.id ?? null);
}
