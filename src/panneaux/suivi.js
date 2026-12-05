/* Suivi des ventes : tableau de bord (en ligne, ventes du mois, gains, marge), liste filtrable,
   statut modifiable sur place, export CSV, export par lot en .zip. */
import { h, fmtPrix, fmtDate } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import * as historique from '../noyau/historique.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { PLATEFORMES, plateforme } from '../plateformes/index.js';
import { vignetteObjet } from './objets.js';
import { zipLot, telecharger } from '../export/export.js';

let dialogue = null;
const filtres = { statut: 'tous', plateforme: 'toutes', periode: 'tout', recherche: '' };
const selection = new Set();

const JOUR = 86400000;
function debutPeriode(p) {
  const d = new Date();
  if (p === 'mois') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  if (p === 'annee') return new Date(d.getFullYear(), 0, 1).getTime();
  if (p === '30j') return Date.now() - 30 * JOUR;
  return 0;
}

/* Chiffres clés. */
export function statistiques(objets) {
  const mois = debutPeriode('mois');
  const vendus = objets.filter((o) => o.statut === 'vendu');
  const prixVente = (o) => o.prix.vendu ?? o.prix.affiche ?? 0;
  const margeDe = (o) => (o.prix.achat != null ? prixVente(o) - o.prix.achat : null);
  const durees = vendus.filter((o) => o.dates.enLigne && o.dates.vendu).map((o) => o.dates.vendu - o.dates.enLigne);
  const marges = vendus.map(margeDe).filter((m) => m != null);
  return {
    enLigne: objets.filter((o) => o.statut === 'enLigne').length,
    reserves: objets.filter((o) => o.statut === 'reserve').length,
    brouillons: objets.filter((o) => o.statut === 'brouillon').length,
    vendusMois: vendus.filter((o) => (o.dates.vendu || 0) >= mois).length,
    gainsMois: vendus.filter((o) => (o.dates.vendu || 0) >= mois).reduce((s, o) => s + prixVente(o), 0),
    gainsTotal: vendus.reduce((s, o) => s + prixVente(o), 0),
    margeTotale: marges.reduce((s, m) => s + m, 0),
    margeConnue: marges.length,
    vendus: vendus.length,
    valeurEnLigne: objets.filter((o) => o.statut === 'enLigne' || o.statut === 'reserve').reduce((s, o) => s + (o.prix.affiche || 0), 0),
    dureeMoyenne: durees.length ? Math.round(durees.reduce((s, d) => s + d, 0) / durees.length / JOUR) : null,
  };
}

function filtrer(objets) {
  const debut = debutPeriode(filtres.periode);
  const r = filtres.recherche;
  return objets.filter((o) =>
    (filtres.statut === 'tous' || o.statut === filtres.statut) &&
    (filtres.plateforme === 'toutes' || o.plateformes.includes(filtres.plateforme)) &&
    (!debut || Math.max(o.modifie || 0, o.dates.vendu || 0, o.dates.enLigne || 0) >= debut) &&
    (!r || `${o.titre} ${o.typeObjet} ${o.notes} ${o.annonce?.infos?.marque || ''}`.toLowerCase().includes(r)));
}

function changerStatut(o, statut) {
  const dates = { ...o.dates };
  if (statut === 'enLigne' && !dates.enLigne) dates.enLigne = Date.now();
  if (statut === 'vendu' && !dates.vendu) dates.vendu = Date.now();
  if (statut !== 'vendu') dates.vendu = null;
  const prix = statut === 'vendu' && o.prix.vendu == null ? { ...o.prix, vendu: o.prix.affiche } : o.prix;
  return historique.executer({
    libelle: `Statut : ${depot.STATUTS[statut].libelle}`,
    faire: () => depot.majObjet(o.id, { statut, dates, prix }),
    defaire: () => depot.majObjet(o.id, { statut: o.statut, dates: o.dates, prix: o.prix }),
  });
}

function csv(objets) {
  const cel = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const nombre = (n) => (n == null ? '' : String(n).replace('.', ','));
  const jour = (t) => (t ? new Date(t).toLocaleDateString('fr-FR') : '');
  const lignes = [['Titre', 'Type', 'Statut', 'Plateformes', 'Prix achat', 'Prix affiché', 'Prix vendu', 'Marge', 'Mis en ligne', 'Vendu le', 'Créé le']];
  for (const o of objets) {
    const v = o.prix.vendu ?? null;
    lignes.push([o.titre, o.typeObjet, depot.STATUTS[o.statut].libelle, o.plateformes.map((p) => plateforme(p)?.nom || p).join(', '),
      nombre(o.prix.achat), nombre(o.prix.affiche), nombre(v), nombre(v != null && o.prix.achat != null ? v - o.prix.achat : null),
      jour(o.dates.enLigne), jour(o.dates.vendu), jour(o.cree)]);
  }
  return '﻿' + lignes.map((l) => l.map(cel).join(';')).join('\r\n'); // BOM + « ; » : s'ouvre bien dans Excel en français
}

function construire() {
  const tuiles = h('div', { class: 'tuiles' });
  const liste = h('div', { class: 'suivi-liste', role: 'list' });
  const resume = h('p', { class: 'muet petit' });
  const barreLot = h('div', { class: 'barre-lot', hidden: true });

  const select = (valeurs, cle, label) => h('select', { class: 'champ', 'aria-label': label, onchange: (e) => { filtres[cle] = e.target.value; dessiner(); } },
    ...valeurs.map(([v, l]) => h('option', { value: v, selected: filtres[cle] === v || null }, l)));
  const barreFiltres = h('div', { class: 'filtres-suivi' },
    h('input', { class: 'champ', type: 'search', placeholder: 'Rechercher…', 'aria-label': 'Rechercher', oninput: (e) => { filtres.recherche = e.target.value.trim().toLowerCase(); dessiner(); } }),
    select([['tous', 'Tous les statuts'], ...Object.entries(depot.STATUTS).map(([k, s]) => [k, s.libelle])], 'statut', 'Statut'),
    select([['toutes', 'Toutes les plateformes'], ...PLATEFORMES.map((p) => [p.id, p.nom])], 'plateforme', 'Plateforme'),
    select([['tout', 'Depuis toujours'], ['mois', 'Ce mois-ci'], ['30j', '30 derniers jours'], ['annee', 'Cette année']], 'periode', 'Période'));

  function tuile(valeur, libelle, detail) {
    return h('div', { class: 'tuile' }, h('span', { class: 'tuile-valeur' }, valeur), h('span', { class: 'tuile-libelle' }, libelle), detail ? h('span', { class: 'muet petit' }, detail) : null);
  }

  function dessiner() {
    const tous = depot.listerObjets();
    const s = statistiques(tous);
    tuiles.replaceChildren(
      tuile(String(s.enLigne), 'En ligne', s.reserves ? `+ ${s.reserves} réservé${s.reserves > 1 ? 's' : ''}` : `${fmtPrix(s.valeurEnLigne)} affichés`),
      tuile(String(s.vendusMois), 'Vendus ce mois', fmtPrix(s.gainsMois)),
      tuile(fmtPrix(s.gainsTotal), 'Total gagné', `${s.vendus} vente${s.vendus > 1 ? 's' : ''}`),
      tuile(fmtPrix(s.margeTotale), 'Marge totale', s.margeConnue < s.vendus ? `sur ${s.margeConnue} vente${s.margeConnue > 1 ? 's' : ''} (prix d’achat connu)` : null),
      tuile(s.dureeMoyenne == null ? '—' : `${s.dureeMoyenne} j`, 'Pour vendre', 'en moyenne'),
      tuile(String(s.brouillons), 'Brouillons', 'à finir'));

    const visibles = filtrer(tous);
    for (const id of [...selection]) if (!visibles.some((o) => o.id === id)) selection.delete(id);
    resume.textContent = `${visibles.length} objet${visibles.length > 1 ? 's' : ''}`;
    liste.replaceChildren(...visibles.map((o) => {
      const titre = o.titre || 'Sans titre';
      const marge = o.prix.achat != null && (o.prix.vendu ?? o.prix.affiche) != null ? (o.prix.vendu ?? o.prix.affiche) - o.prix.achat : null;
      return h('div', { class: 'ligne-suivi', role: 'listitem' },
        h('input', { type: 'checkbox', 'aria-label': `Sélectionner ${titre}`, checked: selection.has(o.id) || null,
          onchange: (e) => { if (e.target.checked) selection.add(o.id); else selection.delete(o.id); majLot(); } }),
        vignetteObjet(o, titre),
        h('button', { class: 'ligne-titre', type: 'button', title: 'Ouvrir', onclick: () => { etat.choisirObjet(o.id); dialogue.close(); } },
          h('strong', {}, titre),
          h('span', { class: 'muet petit' }, [
            o.plateformes.map((p) => plateforme(p)?.nom).filter(Boolean).join(' · '),
            o.dates.vendu ? `vendu le ${new Date(o.dates.vendu).toLocaleDateString('fr-FR')}` : o.dates.enLigne ? `en ligne depuis le ${new Date(o.dates.enLigne).toLocaleDateString('fr-FR')}` : `modifié ${fmtDate(o.modifie)}`,
          ].filter(Boolean).join(' — '))),
        h('span', { class: 'ligne-prix' }, o.prix.vendu != null ? fmtPrix(o.prix.vendu) : o.prix.affiche != null ? fmtPrix(o.prix.affiche) : '—',
          marge != null ? h('span', { class: `petit ${marge < 0 ? 'negatif' : 'muet'}` }, `${marge >= 0 ? '+' : ''}${fmtPrix(marge)}`) : null),
        h('select', { class: 'champ statut-select', 'aria-label': `Statut de ${titre}`, style: `border-left: 4px solid ${depot.STATUTS[o.statut].couleur}`,
          onchange: (e) => changerStatut(o, e.target.value) },
          ...Object.entries(depot.STATUTS).map(([k, st]) => h('option', { value: k, selected: o.statut === k || null }, st.libelle))));
    }));
    if (!visibles.length) liste.append(h('p', { class: 'vide-msg' }, tous.length ? 'Aucun objet ne correspond aux filtres.' : 'Aucun objet pour l’instant.'));
    majLot();
  }

  function majLot() {
    barreLot.hidden = selection.size === 0;
    barreLot.replaceChildren(
      h('span', {}, `${selection.size} sélectionné${selection.size > 1 ? 's' : ''}`),
      h('button', { class: 'btn', type: 'button', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await zipLot([...selection], {}, (i, n) => toast(`Préparation ${i + 1} / ${n}…`)); toast('Zip du lot téléchargé'); }
        catch (err) { toast(err.message || 'Export impossible.'); }
      } }, h('span', { html: icone('telecharger', 18) }), 'Zip photos + annonces'),
      h('button', { class: 'lien', type: 'button', onclick: () => { selection.clear(); dessiner(); } }, 'Tout désélectionner'));
  }

  dialogue = h('dialog', { class: 'dialogue large', 'aria-labelledby': 'titre-suivi' },
    h('header', { class: 'dialogue-tete' },
      h('h2', { id: 'titre-suivi' }, 'Suivi des ventes'),
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Fermer', html: icone('fermer'), onclick: () => dialogue.close() })),
    h('section', {}, tuiles),
    h('section', {}, barreFiltres,
      h('div', { class: 'rangee entre' }, resume,
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          await telecharger(new Blob([csv(filtrer(depot.listerObjets()))], { type: 'text/csv' }), `my-studio-ventes-${new Date().toISOString().slice(0, 10)}.csv`);
        } }, h('span', { html: icone('telecharger', 18) }), 'Tableau (.csv)')),
      barreLot, liste));
  dialogue.addEventListener('click', (e) => { if (e.target === dialogue) dialogue.close(); });
  document.body.append(dialogue);
  ecouter('objets:change', () => { if (dialogue.open) dessiner(); });
  dialogue._dessiner = dessiner;
}

export function ouvrirSuivi() {
  if (!dialogue) construire();
  dialogue._dessiner();
  dialogue.showModal();
}
