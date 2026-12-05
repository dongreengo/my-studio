/* Panneau « Fiche » : les informations de l'objet ouvert (titre, statut, prix, notes).
   Chaque modification est enregistrée tout de suite et peut être annulée. */
import { h, fmtPrix } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import * as historique from '../noyau/historique.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { fermerFeuille } from '../ui/mise-en-page.js';

/* Lit un prix saisi à la française (« 12,50 € ») ; vide → null. */
export function lirePrix(texte) {
  const t = String(texte ?? '').replace(/\s|€/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

/* Modifie des champs de l'objet courant, de façon annulable. */
async function modifier(id, champs, libelle, fusion) {
  const avant = depot.obtenirObjet(id);
  if (!avant) return;
  const ancien = Object.fromEntries(Object.keys(champs).map((k) => [k, avant[k]]));
  await historique.executer({
    libelle, fusion,
    faire: () => depot.majObjet(id, champs),
    defaire: () => depot.majObjet(id, ancien),
  });
}

/* Changer de statut met aussi à jour les dates (mise en ligne, vente). */
function champsPourStatut(objet, statut) {
  const dates = { ...objet.dates };
  if (statut === 'enLigne' && !dates.enLigne) dates.enLigne = Date.now();
  if (statut === 'vendu' && !dates.vendu) dates.vendu = Date.now();
  if (statut !== 'vendu') dates.vendu = null;
  return { statut, dates };
}

async function supprimer(id) {
  const avant = depot.obtenirObjet(id);
  if (!avant) return;
  const suivant = depot.listerObjets().find((o) => o.id !== id)?.id ?? null;
  await historique.executer({
    libelle: 'Supprimer',
    faire: async () => { await depot.supprimerObjet(id); etat.choisirObjet(suivant); },
    defaire: async () => { const ecriture = depot.restaurerObjet(avant); etat.choisirObjet(id); await ecriture; },
  });
  fermerFeuille();
  toast(`« ${avant.titre || 'Sans titre'} » supprimé`, { libelle: 'Annuler', fn: () => historique.annuler() });
}

export const panneauFiche = {
  id: 'fiche',
  titre: 'Fiche de l’objet',
  titreCourt: 'Fiche',
  icone: 'fiche',
  zone: 'droite',
  monter(corps) {
    let idAffiche = undefined;
    const champs = {}; // nom → élément de saisie

    function champTexte(nom, libelle, attrs = {}) {
      const el = h(attrs.multiligne ? 'textarea' : 'input', {
        class: 'champ', id: `fiche-${nom}`, name: nom, rows: attrs.multiligne ? 4 : null,
        type: attrs.multiligne ? null : 'text', placeholder: attrs.placeholder || '', autocomplete: 'off',
        oninput: (e) => modifier(idAffiche, { [nom]: e.target.value }, libelle, `${idAffiche}:${nom}`),
      });
      champs[nom] = el;
      return h('label', { class: 'bloc-champ', for: `fiche-${nom}` }, h('span', { class: 'etiquette' }, libelle), el);
    }

    function champPrix(cle, libelle) {
      const el = h('input', {
        class: 'champ prix', id: `fiche-prix-${cle}`, type: 'text', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off',
        oninput: (e) => {
          const o = depot.obtenirObjet(idAffiche);
          const v = lirePrix(e.target.value);
          e.target.toggleAttribute('aria-invalid', e.target.value.trim() !== '' && v == null);
          if (v === o.prix[cle] || (e.target.value.trim() !== '' && v == null)) return;
          modifier(idAffiche, { prix: { ...o.prix, [cle]: v } }, libelle, `${idAffiche}:prix-${cle}`);
        },
      });
      champs[`prix.${cle}`] = el;
      return h('label', { class: 'bloc-champ', for: el.id }, h('span', { class: 'etiquette' }, libelle),
        h('span', { class: 'champ-euro' }, el, h('span', { 'aria-hidden': 'true' }, '€')));
    }

    const statuts = h('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Statut' },
      ...Object.entries(depot.STATUTS).map(([k, s]) => h('button', {
        type: 'button', role: 'radio', 'data-statut': k, 'aria-checked': 'false',
        onclick: () => {
          const o = depot.obtenirObjet(idAffiche);
          if (o && o.statut !== k) modifier(idAffiche, champsPourStatut(o, k), `Statut : ${s.libelle}`);
        },
      }, h('span', { class: 'pastille', style: `background:${s.couleur}` }), s.libelle)));

    const marge = h('p', { class: 'marge' });
    const formulaire = h('div', { class: 'formulaire' },
      champTexte('titre', 'Titre', { placeholder: 'Ex. : Veste en jean Levi’s taille M' }),
      champTexte('typeObjet', 'Type d’objet', { placeholder: 'Ex. : vêtement, électroménager, jouet…' }),
      h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Statut'), statuts),
      h('div', { class: 'grille-prix' }, champPrix('achat', 'Prix d’achat'), champPrix('affiche', 'Prix affiché'), champPrix('vendu', 'Prix vendu')),
      marge,
      champTexte('notes', 'Notes', { multiligne: true, placeholder: 'Défauts, accessoires, où il est rangé…' }),
      h('button', { class: 'btn danger', type: 'button', onclick: () => supprimer(idAffiche) },
        h('span', { html: icone('corbeille', 18) }), 'Supprimer cet objet'),
    );
    const vide = h('p', { class: 'vide-msg' }, 'Aucun objet ouvert.');
    corps.append(formulaire, vide);

    /* Met les champs à jour sans écraser ce que l'utilisateur est en train de taper. */
    function remplir() {
      const o = etat.objetCourantId() ? depot.obtenirObjet(etat.objetCourantId()) : null;
      formulaire.hidden = !o; vide.hidden = !!o;
      if (!o) { idAffiche = null; return; }
      const nouvelObjet = idAffiche !== o.id;
      idAffiche = o.id;
      for (const nom of ['titre', 'typeObjet', 'notes']) {
        if (champs[nom].value !== o[nom]) champs[nom].value = o[nom];
      }
      for (const cle of ['achat', 'affiche', 'vendu']) {
        const el = champs[`prix.${cle}`];
        // On ne réécrit pas un prix en cours de saisie s'il vaut déjà la même chose (« 12, » → 12).
        if (nouvelObjet || lirePrix(el.value) !== o.prix[cle]) {
          el.value = o.prix[cle] == null ? '' : String(o.prix[cle]).replace('.', ',');
          el.removeAttribute('aria-invalid');
        }
      }
      statuts.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.statut === o.statut)));
      const { achat, affiche, vendu } = o.prix;
      const reference = vendu ?? affiche;
      marge.textContent = achat != null && reference != null
        ? `Marge ${vendu != null ? 'réelle' : 'prévue'} : ${fmtPrix(reference - achat)}`
        : '';
    }

    ecouter('selection:change', remplir);
    ecouter('objets:change', ({ id, tout } = {}) => { if (tout || id === etat.objetCourantId()) remplir(); });
    remplir();
  },
};
