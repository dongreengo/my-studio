/* État de l'interface partagé entre les panneaux : quel objet est ouvert. */
import { emettre } from './bus.js';
import * as depot from './depot.js';

let objetCourant = null;

export function objetCourantId() { return objetCourant; }

export function choisirObjet(id) {
  if (id === objetCourant) return;
  objetCourant = id;
  depot.ecrirePref('dernierObjet', id);
  emettre('selection:change', id);
}

/* Au démarrage : on rouvre le dernier objet consulté, s'il existe encore. */
export async function demarrer() {
  const dernier = await depot.lirePref('dernierObjet', null);
  objetCourant = dernier && depot.obtenirObjet(dernier) ? dernier : (depot.listerObjets()[0]?.id ?? null);
}
