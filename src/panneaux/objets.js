/* Panneau « Objets » : la liste de tous les objets à vendre, avec recherche et filtre par statut. */
import { h, fmtDate, fmtPrix } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import * as historique from '../noyau/historique.js';
import { icone } from '../ui/icones.js';
import { fermerFeuille } from '../ui/mise-en-page.js';
import { idCouverture, urlPhoto } from '../photos/photos.js';

let recherche = '';
let filtre = 'tous';

/* Crée un objet vide et l'ouvre. Annulable. */
export async function nouvelObjet() {
  const objet = depot.nouvelObjet();
  await historique.executer({
    libelle: 'Nouvel objet',
    // On ouvre l'objet AVANT d'attendre l'écriture sur le disque : sinon, sur un appareil lent,
    // ce qu'on tape tout de suite irait dans l'objet précédent.
    faire: async () => { const ecriture = depot.restaurerObjet(objet); etat.choisirObjet(objet.id); await ecriture; },
    defaire: async () => {
      await depot.supprimerObjet(objet.id);
      if (etat.objetCourantId() === objet.id) etat.choisirObjet(depot.listerObjets()[0]?.id ?? null);
    },
  });
  fermerFeuille();
}

/* Vignette d'un objet : sa photo de couverture, ou à défaut la première lettre du titre. */
export function vignetteObjet(o, titre) {
  const el = h('span', { class: 'vignette', 'aria-hidden': 'true' }, titre.trim()[0]?.toUpperCase() || '?');
  const couv = idCouverture(o);
  if (couv) {
    urlPhoto(couv, 'vignette').then((url) => {
      if (url) el.replaceChildren(h('img', { src: url, alt: '' }));
    });
  }
  return el;
}

export const panneauObjets = {
  id: 'objets',
  titre: 'Objets',
  etapes: [1],
  icone: 'objets',
  zone: 'gauche',
  monter(corps) {
    const champ = h('input', {
      type: 'search', class: 'champ', placeholder: 'Rechercher…', 'aria-label': 'Rechercher un objet',
      oninput: (e) => { recherche = e.target.value.trim().toLowerCase(); dessinerListe(); },
    });
    const puces = h('div', { class: 'puces', role: 'group', 'aria-label': 'Filtrer par statut' });
    const liste = h('ul', { class: 'liste-objets', role: 'list' });

    corps.append(
      h('button', { class: 'btn principal large', type: 'button', onclick: nouvelObjet },
        h('span', { html: icone('plus', 20) }), 'Nouvel objet'),
      h('div', { class: 'recherche' }, h('span', { html: icone('recherche', 18) }), champ),
      puces,
      liste,
    );

    function dessinerPuces(tous) {
      const comptes = { tous: tous.length };
      for (const o of tous) comptes[o.statut] = (comptes[o.statut] || 0) + 1;
      const choix = [['tous', 'Tous'], ...Object.entries(depot.STATUTS).map(([k, s]) => [k, s.libelle])];
      puces.replaceChildren(...choix.map(([k, libelle]) => h('button', {
        type: 'button', class: 'puce', 'aria-pressed': String(filtre === k),
        onclick: () => { filtre = k; dessinerListe(); },
      },
      k !== 'tous' && h('span', { class: 'pastille', style: `background:${depot.STATUTS[k].couleur}` }),
      libelle, h('span', { class: 'n' }, comptes[k] || 0))));
    }

    function dessinerListe() {
      const tous = depot.listerObjets();
      dessinerPuces(tous);
      const visibles = tous.filter((o) =>
        (filtre === 'tous' || o.statut === filtre) &&
        (!recherche || `${o.titre} ${o.typeObjet} ${o.notes}`.toLowerCase().includes(recherche)));
      const courant = etat.objetCourantId();

      if (!tous.length) {
        liste.replaceChildren(h('li', { class: 'vide-msg' }, 'Aucun objet pour l’instant. Commence par « Nouvel objet ».'));
        return;
      }
      if (!visibles.length) {
        liste.replaceChildren(h('li', { class: 'vide-msg' }, 'Aucun objet ne correspond.'));
        return;
      }
      liste.replaceChildren(...visibles.map((o) => {
        const st = depot.STATUTS[o.statut];
        const titre = o.titre || 'Sans titre';
        return h('li', {},
          h('button', {
            type: 'button', class: 'carte-objet', 'aria-current': o.id === courant ? 'true' : null,
            onclick: () => { etat.choisirObjet(o.id); fermerFeuille(); },
          },
          vignetteObjet(o, titre),
          h('span', { class: 'carte-texte' },
            h('span', { class: 'carte-titre' + (o.titre ? '' : ' muet') }, titre),
            h('span', { class: 'carte-meta' },
              h('span', { class: 'pastille', style: `background:${st.couleur}` }), st.libelle,
              ' · ', fmtDate(o.modifie))),
          h('span', { class: 'carte-prix' }, o.prix.affiche != null ? fmtPrix(o.prix.affiche) : '')));
      }));
    }

    ecouter('objets:change', dessinerListe);
    ecouter('selection:change', dessinerListe);
    dessinerListe();
  },
};
