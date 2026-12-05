/* Mise en page à panneaux.
   - Sur PC : les panneaux sont ancrés dans une colonne à gauche ou à droite de l'atelier central.
     On peut les replier, les changer de côté, et élargir les colonnes. La disposition est mémorisée.
   - Sur téléphone : les mêmes panneaux s'ouvrent dans une feuille qui glisse du bas,
     depuis la barre d'onglets. Le bouton « retour » d'Android ferme la feuille.
   - Sur PC encore : un panneau peut flotter au-dessus de l'atelier (déplaçable, redimensionnable),
     ou partir dans une fenêtre séparée (pour un 2e écran). Tout est mémorisé, sauf les fenêtres
     qui se rouvrent d'un clic (un navigateur n'ouvre pas de fenêtre tout seul). */
import { h, $, differer } from '../noyau/utils.js';
import { icone } from './icones.js';
import { LARGEUR_PC } from '../config.js';
import * as depot from '../noyau/depot.js';
import { emettre } from '../noyau/bus.js';
import { toast } from './toast.js';

const panneaux = new Map();            // id → { def, section, corps }
let disposition = { panneaux: {}, largeurs: { gauche: 300, droite: 340 } };
let modePC = true;
let feuilleOuverte = null;             // id du panneau affiché dans la feuille (mobile)
const requetePC = matchMedia(`(min-width: ${LARGEUR_PC}px)`);

const sauverDisposition = differer(() => depot.ecrirePref('disposition', disposition), 300);

export function estPC() { return modePC; }

/* Numéros d'étapes du parcours : « 2-5 » si elles se suivent, sinon « 6·7 ». */
function libelleEtapes(e) {
  const suite = e.every((n, i) => !i || n === e[i - 1] + 1);
  return suite && e.length > 2 ? `${e[0]}-${e.at(-1)}` : e.join('·');
}

/* Enregistre un panneau. def = { id, titre, icone, zone: 'gauche'|'droite', monter(corps) } */
export function ajouterPanneau(def) {
  const corps = h('div', { class: 'panneau-corps' });
  const section = h('section', { class: 'panneau', 'data-id': def.id, 'aria-label': def.titre },
    h('header', { class: 'panneau-tete' },
      h('span', { class: 'panneau-ico', html: icone(def.icone, 18) }),
      h('h2', {}, def.titre),
      def.etapes ? h('span', { class: 'panneau-etapes', title: `Étapes ${def.etapes.join(', ')} du parcours` }, libelleEtapes(def.etapes)) : null,
      h('button', { class: 'btn-ico petit seul-pc bt-flotter', type: 'button', title: 'Détacher (panneau flottant)', 'aria-label': 'Détacher ou ancrer le panneau', html: icone('flotter', 18), onclick: () => basculerFlottant(def.id) }),
      h('button', { class: 'btn-ico petit seul-pc bt-fenetre', type: 'button', title: 'Ouvrir dans une fenêtre (2e écran)', 'aria-label': 'Ouvrir dans une fenêtre séparée', html: icone('fenetre', 18), onclick: () => ouvrirFenetre(def.id) }),
      h('button', { class: 'btn-ico petit seul-pc bt-cote', type: 'button', title: 'Changer de côté', 'aria-label': 'Changer de côté', html: icone('deplacer', 18), onclick: () => changerCote(def.id) }),
      h('button', { class: 'btn-ico petit seul-pc bt-plus', type: 'button', title: 'Plus d’actions', 'aria-label': 'Plus d’actions', onclick: (e) => e.currentTarget.parentElement.classList.toggle('actions-ouvertes') }, '⋯'),
      h('button', { class: 'btn-ico petit seul-pc bt-replier', type: 'button', title: 'Replier', 'aria-label': 'Replier ou déplier', html: icone('replier', 18), onclick: () => replier(def.id) }),
      h('button', { class: 'btn-ico petit seul-mobile', type: 'button', title: 'Fermer', 'aria-label': 'Fermer', html: icone('fermer', 18), onclick: () => fermerFeuille() }),
    ),
    corps,
  );
  panneaux.set(def.id, { def, section, corps });
  installerFlottant(def.id, section);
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
    h('div', { class: 'plan' }, colG, poigneeG, main, poigneeD, colD, h('div', { class: 'calque-flottant' })),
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
  const calque = $('.calque-flottant');
  for (const { def, section } of panneaux.values()) {
    if (feuilleOuverte === def.id || fenetres.has(def.id)) continue;
    const reglage = disposition.panneaux[def.id] || {};
    const flottant = modePC && reglage.zone === 'flottant';
    const zone = reglage.zone === 'gauche' || reglage.zone === 'droite' ? reglage.zone : (reglage.cote || def.zone);
    section.classList.toggle('replie', !!reglage.replie && !flottant);
    section.classList.toggle('flottant', flottant);
    section.querySelector('.bt-replier')?.setAttribute('aria-expanded', String(!reglage.replie));
    if (flottant) {
      const f = reglage.flottant || {};
      Object.assign(section.style, { left: `${f.x ?? 80}px`, top: `${f.y ?? 80}px`, width: `${f.l ?? 340}px`, height: `${f.h ?? 460}px` });
      calque.append(section);
    } else {
      section.style.cssText = '';
      cols[zone].append(section);
    }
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
  const r = disposition.panneaux[id] || {};
  const actuelle = r.zone === 'gauche' || r.zone === 'droite' ? r.zone : (r.cote || p.def.zone);
  regler(id, { zone: actuelle === 'gauche' ? 'droite' : 'gauche', replie: false });
}

/* ---------- PC : panneaux flottants ---------- */

/* Détacher un panneau (il flotte au-dessus de l'atelier) ou le remettre dans sa colonne. */
export function basculerFlottant(id) {
  const p = panneaux.get(id);
  const r = disposition.panneaux[id] || {};
  if (r.zone === 'flottant') { regler(id, { zone: r.cote || p.def.zone }); return; }
  const b = p.section.getBoundingClientRect();
  const plan = $('.plan').getBoundingClientRect();
  regler(id, {
    zone: 'flottant', cote: r.zone === 'gauche' || r.zone === 'droite' ? r.zone : p.def.zone, replie: false,
    flottant: r.flottant || { x: Math.round(b.left - plan.left + 40), y: Math.round(b.top - plan.top + 20), l: Math.round(b.width), h: Math.min(520, Math.round(plan.height - 60)) },
  });
}

/* Déplacer (par l'en-tête) et redimensionner (coin bas-droit) un panneau flottant. */
function installerFlottant(id, section) {
  const tete = section.querySelector('.panneau-tete');
  tete.addEventListener('pointerdown', (e) => {
    if (!section.classList.contains('flottant') || e.target.closest('button')) return;
    e.preventDefault();
    tete.setPointerCapture(e.pointerId);
    const plan = $('.plan').getBoundingClientRect();
    const x0 = e.clientX - section.offsetLeft, y0 = e.clientY - section.offsetTop;
    const bouger = (ev) => {
      const x = Math.max(0, Math.min(plan.width - 120, ev.clientX - x0));
      const y = Math.max(0, Math.min(plan.height - 48, ev.clientY - y0));
      section.style.left = `${x}px`; section.style.top = `${y}px`;
    };
    const finir = () => {
      tete.removeEventListener('pointermove', bouger);
      memoriserFlottant(id, section);
    };
    tete.addEventListener('pointermove', bouger);
    tete.addEventListener('pointerup', finir, { once: true });
    tete.addEventListener('pointercancel', finir, { once: true });
    // le dernier panneau touché passe devant
    $('.calque-flottant').append(section);
  });
  // taille changée avec la poignée CSS (resize) : on la mémorise
  new ResizeObserver(differer(() => { if (section.classList.contains('flottant')) memoriserFlottant(id, section); }, 400)).observe(section);
}
function memoriserFlottant(id, section) {
  const f = { x: section.offsetLeft, y: section.offsetTop, l: section.offsetWidth, h: section.offsetHeight };
  const ancien = disposition.panneaux[id]?.flottant || {};
  if (f.x === ancien.x && f.y === ancien.y && f.l === ancien.l && f.h === ancien.h) return;
  disposition.panneaux[id] = { ...(disposition.panneaux[id] || {}), flottant: f };
  sauverDisposition();
}

/* ---------- PC : panneau dans une fenêtre séparée (2e écran) ---------- */
const fenetres = new Map();   // id → fenêtre

export function ouvrirFenetre(id) {
  const p = panneaux.get(id);
  if (!p) return;
  if (fenetres.has(id)) { fenetres.get(id).close(); return; }   // dans la fenêtre, le bouton la referme
  const f = disposition.panneaux[id]?.fenetre || { l: 420, h: 760 };
  const w = window.open('', `my-studio-${id}`, `popup,width=${f.l},height=${f.h}${f.x != null ? `,left=${f.x},top=${f.y}` : ''}`);
  if (!w) { toast('Fenêtre bloquée par le navigateur : autorise les fenêtres pour My Studio.'); return; }
  const d = w.document;
  d.open();
  d.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title></title></head><body class="fenetre-panneau"></body></html>');
  d.close();
  d.title = `${p.def.titre} · My Studio`;
  // Mêmes styles et même thème que la fenêtre principale
  for (const lien of document.querySelectorAll('link[rel="stylesheet"]')) {
    d.head.append(Object.assign(d.createElement('link'), { rel: 'stylesheet', href: lien.href }));
  }
  const majTheme = () => {
    for (const a of ['data-theme', 'class']) {
      const v = document.documentElement.getAttribute(a);
      if (v == null) d.documentElement.removeAttribute(a); else d.documentElement.setAttribute(a, v);
    }
    d.documentElement.classList.remove('mode-mobile'); d.documentElement.classList.add('mode-pc');
  };
  majTheme();
  const obs = new MutationObserver(majTheme);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });

  fenetres.set(id, w);
  p.section.classList.remove('replie', 'flottant');
  p.section.style.cssText = '';
  d.body.append(d.adoptNode(p.section));
  placerPanneaux();
  emettre('disposition:change', disposition);

  // Raccourcis (annuler / rétablir) : renvoyés à la fenêtre principale
  w.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey }));
    }
  });
  const memoriser = differer(() => {
    disposition.panneaux[id] = { ...(disposition.panneaux[id] || {}), fenetre: { x: w.screenX, y: w.screenY, l: w.outerWidth, h: w.outerHeight } };
    sauverDisposition();
  }, 500);
  w.addEventListener('resize', memoriser);
  // Fenêtre fermée : le panneau revient à sa place
  const rentrer = () => {
    if (!fenetres.has(id)) return;
    memoriser();
    fenetres.delete(id);
    obs.disconnect();
    document.querySelector('.colonne')?.append(document.adoptNode(p.section));
    placerPanneaux();
    emettre('disposition:change', disposition);
  };
  w.addEventListener('pagehide', rentrer);
  const veille = setInterval(() => { if (w.closed) { clearInterval(veille); rentrer(); } }, 800);
  // Fermer l'appli ferme aussi ses fenêtres
  addEventListener('pagehide', () => { try { w.close(); } catch { /* déjà fermée */ } });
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
