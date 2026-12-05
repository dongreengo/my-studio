/* Annuler / rétablir pour toute l'appli.
   Chaque action de l'utilisateur est enregistrée comme une paire { faire, defaire }.
   Exemple :
     await historique.executer({
       libelle: 'Renommer',
       faire:   () => depot.majObjet(id, { titre: nouveau }),
       defaire: () => depot.majObjet(id, { titre: ancien }),
     });
   Les actions qui se suivent avec la même « fusion » (ex. frappe dans un champ) n'en font qu'une. */
import { emettre } from './bus.js';

const MAX = 100;
const passe = [];
const futur = [];
let occupe = false;

function prevenir() {
  emettre('historique:change', {
    peutAnnuler: passe.length > 0,
    peutRetablir: futur.length > 0,
    prochainAnnuler: passe.at(-1)?.libelle || '',
    prochainRetablir: futur.at(-1)?.libelle || '',
  });
}

export async function executer(action) {
  await action.faire();
  const dernier = passe.at(-1);
  // Fusion : on garde le « defaire » de la première action et le « faire » de la dernière.
  if (action.fusion && dernier && dernier.fusion === action.fusion && Date.now() - dernier.quand < 1500) {
    dernier.faire = action.faire;
    dernier.quand = Date.now();
  } else {
    passe.push({ ...action, quand: Date.now() });
    if (passe.length > MAX) passe.shift();
  }
  futur.length = 0;
  prevenir();
}

export async function annuler() {
  if (occupe || !passe.length) return null;
  occupe = true;
  const a = passe.pop();
  try { await a.defaire(); futur.push(a); } finally { occupe = false; prevenir(); }
  return a.libelle;
}

export async function retablir() {
  if (occupe || !futur.length) return null;
  occupe = true;
  const a = futur.pop();
  try { await a.faire(); passe.push(a); } finally { occupe = false; prevenir(); }
  return a.libelle;
}

export function vider() { passe.length = 0; futur.length = 0; prevenir(); }
