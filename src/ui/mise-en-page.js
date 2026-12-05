/* Mise en page à panneaux.
   - Sur PC : les panneaux sont ancrés dans une colonne à gauche ou à droite de l'atelier central.
     On peut les replier, les changer de côté, et élargir les colonnes. La disposition est mémorisée.
   - Sur téléphone : les mêmes panneaux s'ouvrent dans une feuille qui glisse du bas,
     depuis la barre d'onglets. Le bouton « retour » d'Android ferme la feuille.
   Étape 6 : panneaux flottants et sortie dans une fenêtre séparée (2e écran). */
import { h, $, differer } from '../noyau/utils.js';
import { icone } from './icones.js';
import { LARGEUR_PC } from '../config.js';
import * as depot from '../noyau/depot.js';
import { emettre } from '../noyau/bus.js';

const panneaux = new Map();            // id → { def, section, corps }
let disposition = { panneaux: {}, largeurs: { gauche: 300, droite: 340 } };
let modePC = true;
let feuilleOuverte = null;             // id du panneau affiché dans la feuille (mobile)
const requetePC = matchMedia(`(min-width: ${LARGEUR_PC}px)`);

const sauverDisposition = differer(() => depot.ecrirePref('disposition', disposition), 300);

export function estPC() { return modePC; }

/* Enregistre un panneau. def = { id, titre, icone, zone: 'gauche'|'droite', monter(corps) } */
export function ajouterPanneau(def) {
  const corps = h('div', { class: 'panneau-corps' });
  const section = h('section', { class: 'panneau', 'data-id': def.id, 'aria-label': def.titre },
    h('header', { class: 'panneau-tete' },
      h('span', { class: 'panneau-ico', html: icone(def.icone, 18) }),
      h('h2', {}, def.titre),
      h('button', { class: 'btn-ico petit seul-pc', type: 'button', title: 'Changer de côté', 'aria-label': 'Changer de côté', html: icone('deplacer', 18), onclick: () => changerCote(def.id) }),
      h('button', { class: 'btn-ico petit seul-pc bt-replier', type: 'button', title: 'Replier', 'aria-label': 'Replier ou déplier', html: icone('replier', 18), onclick: () => replier(def.id) }),
      h('button', { class: 'btn-ico petit seul-mobile', type: 'button', title: 'Fermer', 'aria-label': 'Fermer', html: icone('fermer', 18), onclick: () => fermerFeuille() }),
    ),
    corps,
  );
  panneaux.set(def.id, { def, section, corps });
  def.monter(corps);
}

/* Construit le squelette de l'écran. À appeler après avoir ajouté les panneaux. */
export async function construire(racine, { barre, centre }) {
  const sauvee = await depot.lirePref('disposition', null);
  if (sauvee) disposition = { ...disposition, ...sauvee, largeurs: { ...disposition.largeurs, ...(sauvee.largeurs || {}) } };

  const colG = h('aside', { class: 'colonne', 'data-zone': 'gauche' });
  const colD = h('aside', { class: 'colonne', 'data-zone': 'droite' });
  const poigneeG = h('div', { class: 'poignee seul-pc', 'data-zone': 'gauche', role: 'separator', 'aria-label': 'Largeur de la colonne gauche', tabindex: '0' });
  const poigneeD = h('div', { class: 'poignee seul-pc', 'data-zone': 'droite', role: 'separator', 'aria-label': 'Largeur de la colonne droite', tabindex: '0' });
  const main = h('main', { class: 'centre' }, centre);

  // Barre d'onglets (téléphone) : un bouton par panneau, plus l'atelier.
  const onglets = h('nav', { class: 'onglets seul-mobile', 'aria-label': 'Panneaux' },
    h('button', { type: 'button', 'data-ouvre': 'atelier', 'aria-pressed': 'true', onclick: () => fermerFeuille() },
      h('span', { html: icone('photo', 22) }), h('span', {}, 'Atelier')),
    ...[...panneaux.values()].map(({ def }) => h('button', { type: 'button', 'data-ouvre': def.id, 'aria-pressed': 'false', onclick: () => ouvrirFeuille(def.id) },
      h('span', { html: icone(def.icone, 22) }), h('span', {}, def.titreCourt || def.titre))),
  );

  const feuille = h('div', { class: 'feuille', role: 'dialog', 'aria-modal': 'true', hidden: true },
    h('div', { class: 'feuille-poignee', 'aria-hidden': 'true' }, h('span')),
    h('div', { class: 'feuille-corps' }),
  );
  const voile = h('div', { class: 'voile', hidden: true, onclick: () => fermerFeuille() });

  racine.replaceChildren(
    barre,
    h('div', { class: 'plan' }, colG, poigneeG, main, poigneeD, colD),
    onglets, voile, feuille,
  );

  installerPoignees();
  installerGlisseFeuille(feuille);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && feuilleOuverte) fermerFeuille(); });
  addEventListener('popstate', () => { if (feuilleOuverte) fermerFeuille({ depuisRetour: true }); });

  requetePC.addEventListener('change', appliquerMode);
  appliquerMode();
}

/* ---------- PC : colonnes ---------- */

function placerPanneaux() {
  const cols = { gauche: $('.colonne[data-zone="gauche"]'), droite: $('.colonne[data-zone="droite"]') };
  for (const { def, section } of panneaux.values()) {
    if (feuilleOuverte === def.id) continue;
    const reglage = disposition.panneaux[def.id] || {};
    const zone = reglage.zone === 'gauche' || reglage.zone === 'droite' ? reglage.zone : def.zone;
    section.classList.toggle('replie', !!reglage.replie);
    section.querySelector('.bt-replier')?.setAttribute('aria-expanded', String(!reglage.replie));
    cols[zone].append(section);
  }
  for (const [zone, col] of Object.entries(cols)) {
    const visibles = col.querySelectorAll('.panneau:not(.replie)').length;
    const vide = col.children.length === 0;
    col.classList.toggle('vide', vide);
    col.classList.toggle('tout-replie', !vide && visibles === 0);
    document.documentElement.style.setProperty(`--larg-${zone}`, `${disposition.largeurs[zone]}px`);
    $(`.poignee[data-zone="${zone}"]`).hidden = vide || visibles === 0;
  }
}

function regler(id, changement) {
  disposition.panneaux[id] = { ...(disposition.panneaux[id] || {}), ...changement };
  placerPanneaux();
  sauverDisposition();
  emettre('disposition:change', disposition);
}

/* Montre un panneau : déplié et visible sur PC, ouvert dans la feuille sur téléphone. */
export function montrer(id) {
  if (!panneaux.has(id)) return;
  if (!modePC) { ouvrirFeuille(id); return; }
  if (disposition.panneaux[id]?.replie) regler(id, { replie: false });
  panneaux.get(id).section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function replier(id) { regler(id, { replie: !disposition.panneaux[id]?.replie }); }

export function changerCote(id) {
  const p = panneaux.get(id);
  const actuelle = disposition.panneaux[id]?.zone || p.def.zone;
  regler(id, { zone: actuelle === 'gauche' ? 'droite' : 'gauche', replie: false });
}

function installerPoignees() {
  document.querySelectorAll('.poignee').forEach((poignee) => {
    const zone = poignee.dataset.zone;
    const borner = (l) => Math.max(220, Math.min(560, Math.round(l)));
    poignee.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      poignee.setPointerCapture(e.pointerId);
      const x0 = e.clientX, l0 = disposition.largeurs[zone];
      const bouger = (ev) => {
        const dx = ev.clientX - x0;
        disposition.largeurs[zone] = borner(zone === 'gauche' ? l0 + dx : l0 - dx);
        document.documentElement.style.setProperty(`--larg-${zone}`, `${disposition.largeurs[zone]}px`);
      };
      const finir = () => { poignee.removeEventListener('pointermove', bouger); sauverDisposition(); };
      poignee.addEventListener('pointermove', bouger);
      poignee.addEventListener('pointerup', finir, { once: true });
      poignee.addEventListener('pointercancel', finir, { once: true });
    });
    // Au clavier : flèches gauche/droite
    poignee.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const sens = (e.key === 'ArrowRight' ? 1 : -1) * (zone === 'gauche' ? 1 : -1);
      disposition.largeurs[zone] = borner(disposition.largeurs[zone] + sens * 20);
      placerPanneaux();
      sauverDisposition();
    });
  });
}

/* ---------- Téléphone : feuille du bas ---------- */

export function ouvrirFeuille(id) {
  if (modePC) return;
  const p = panneaux.get(id);
  if (!p) return;
  const feuille = $('.feuille');
  const dejaOuverte = !!feuilleOuverte;
  if (feuilleOuverte && feuilleOuverte !== id) rendrePanneau(feuilleOuverte);
  feuilleOuverte = id;
  p.section.classList.remove('replie');
  $('.feuille-corps', feuille).replaceChildren(p.section);
  feuille.setAttribute('aria-label', p.def.titre);
  feuille.hidden = false;
  $('.voile').hidden = false;
  feuille.style.removeProperty('--decalage');
  requestAnimationFrame(() => { feuille.classList.add('ouverte'); $('.voile').classList.add('visible'); });
  // Une entrée d'historique : le bouton « retour » d'Android fermera la feuille au lieu de quitter l'appli.
  if (!dejaOuverte) history.pushState({ feuille: id }, '');
  majOnglets();
  emettre('feuille:ouverte', id);
}

export function fermerFeuille({ depuisRetour = false } = {}) {
  if (!feuilleOuverte) return;
  const feuille = $('.feuille');
  const id = feuilleOuverte;
  feuilleOuverte = null;
  feuille.classList.remove('ouverte');
  $('.voile').classList.remove('visible');
  const fin = () => {
    if (feuilleOuverte) return; // rouverte entre-temps
    feuille.hidden = true; $('.voile').hidden = true;
    rendrePanneau(id);
  };
  if (modePC || matchMedia('(prefers-reduced-motion: reduce)').matches) fin(); else setTimeout(fin, 220);
  if (!depuisRetour && history.state?.feuille) history.back();
  majOnglets();
}

/* Remet le panneau dans sa colonne (invisible sur téléphone, mais à sa place pour le PC). */
function rendrePanneau(id) {
  const p = panneaux.get(id);
  const reglage = disposition.panneaux[id] || {};
  $(`.colonne[data-zone="${reglage.zone || p.def.zone}"]`).append(p.section);
  p.section.classList.toggle('replie', !!reglage.replie && modePC);
}

function majOnglets() {
  document.querySelectorAll('.onglets button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.ouvre === (feuilleOuverte || 'atelier')));
  });
}

/* Glisser la poignée vers le bas ferme la feuille. */
function installerGlisseFeuille(feuille) {
  const poignee = $('.feuille-poignee', feuille);
  let y0 = null;
  poignee.addEventListener('pointerdown', (e) => { y0 = e.clientY; poignee.setPointerCapture(e.pointerId); feuille.classList.add('glisse'); });
  poignee.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    feuille.style.setProperty('--decalage', `${Math.max(0, e.clientY - y0)}px`);
  });
  const fin = (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0; y0 = null;
    feuille.classList.remove('glisse');
    feuille.style.removeProperty('--decalage');
    if (dy > 90) fermerFeuille();
  };
  poignee.addEventListener('pointerup', fin);
  poignee.addEventListener('pointercancel', fin);
}

/* ---------- Bascule PC ↔ téléphone ---------- */
function appliquerMode() {
  const etaitPC = modePC;
  modePC = requetePC.matches;
  document.documentElement.classList.toggle('mode-pc', modePC);
  document.documentElement.classList.toggle('mode-mobile', !modePC);
  if (modePC && feuilleOuverte) fermerFeuille();
  placerPanneaux();
  if (etaitPC !== modePC) emettre('mode:change', modePC ? 'pc' : 'mobile');
}
