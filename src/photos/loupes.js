/* Éditeur de loupes, en plein écran :
   toucher un défaut ajoute une loupe ; on glisse la bulle ou le point pour les déplacer ;
   chaque loupe a sa taille, son grossissement et une annotation (dans la bulle ou à côté). */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import { reglagesDe, rendre } from './rendu.js';
import { modifierReglages } from './photos.js';
import { LOUPE_DEFAUT, loupesDe, placerLoupes, dessinerLoupes } from './habillage.js';
import { icone } from '../ui/icones.js';

const MAX = 6;

export async function ouvrirLoupes(objetId, photoId) {
  const r0 = reglagesDe(depot.obtenirObjet(objetId), photoId);
  let loupes = loupesDe(r0).map((l) => ({ ...LOUPE_DEFAUT, ...l }));
  let choisie = loupes.length - 1;
  const fond = await rendre(photoId, { ...r0, loupes: [], loupe: null }, { tailleMax: 1400 });
  const W = fond.width, H = fond.height, u = Math.min(W, H);

  const vue = h('canvas', { class: 'loupes-vue', width: W, height: H });
  const vc = vue.getContext('2d');
  const scene = h('div', { class: 'recadrage-scene loupes-scene' }, vue);
  const aide = h('p', { class: 'aide editeur-aide' });

  const champTexte = h('input', { class: 'champ', type: 'text', maxlength: 60, placeholder: 'Annotation (ex. : petite rayure)', 'aria-label': 'Annotation',
    oninput: (e) => modifier({ texte: e.target.value }) });
  const segOu = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Place du texte' },
    ...[['cote', 'À côté'], ['dans', 'Dans la bulle']].map(([k, lib]) => h('button', { type: 'button', role: 'radio', 'data-ou': k, onclick: () => modifier({ ou: k }) }, lib)));
  const curseur = (cle, lib, min, max, pas, aff) => {
    const sortie = h('output');
    const entree = h('input', { type: 'range', min, max, step: pas, 'aria-label': lib, oninput: (e) => modifier({ [cle]: Number(e.target.value) }) });
    const el = h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, lib, sortie), entree);
    el.maj = (l) => { entree.value = l[cle]; sortie.textContent = aff(l[cle]); };
    return el;
  };
  const cTaille = curseur('t', 'Taille de la bulle', 0.08, 0.3, 0.01, (v) => `${Math.round(v * 100)} %`);
  const cZoom = curseur('z', 'Grossissement', 1.5, 6, 0.1, (v) => `×${v.toFixed(1).replace('.', ',')}`);
  const btSupprimer = h('button', { class: 'btn petit', type: 'button', onclick: () => { loupes.splice(choisie, 1); choisie = loupes.length - 1; maj(); } },
    h('span', { html: icone('corbeille', 16) }), 'Supprimer cette loupe');
  const btAuto = h('button', { class: 'btn petit', type: 'button', title: 'Replacer la bulle automatiquement', onclick: () => modifier({ bx: null, by: null }) }, 'Placer tout seul');
  const outilsLoupe = h('div', { class: 'loupes-outils' }, champTexte, segOu, cTaille, cZoom, h('div', { class: 'rangee' }, btAuto, btSupprimer));
  const puces = h('div', { class: 'puces enroule loupes-puces' });

  const dialogue = h('dialog', { class: 'editeur recadrage loupes', 'aria-label': 'Loupes sur les défauts' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Loupes sur les défauts'),
      h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider')),
    scene,
    h('footer', { class: 'editeur-outils loupes-pied' }, puces, outilsLoupe, aide));

  function modifier(champs) {
    if (choisie < 0) return;
    // une bulle déplacée garde sa place : on fige les positions automatiques
    loupes = placerLoupes(loupes, W, H);
    Object.assign(loupes[choisie], champs);
    maj();
  }

  function maj() {
    vc.clearRect(0, 0, W, H);
    vc.drawImage(fond, 0, 0);
    dessinerLoupes(vc, W, H, loupes, { choisie });
    // repère du point de la loupe choisie
    if (choisie >= 0) {
      const l = loupes[choisie];
      vc.save(); vc.fillStyle = '#e8541c'; vc.strokeStyle = '#fff'; vc.lineWidth = u * 0.004;
      vc.beginPath(); vc.arc(l.x * W, l.y * H, u * 0.012, 0, Math.PI * 2); vc.fill(); vc.stroke(); vc.restore();
    }
    puces.replaceChildren(...loupes.map((l, i) => h('button', { type: 'button', class: 'puce', 'aria-pressed': String(i === choisie),
      onclick: () => { choisie = i; maj(); } }, `${i + 1}${l.texte?.trim() ? ` · ${l.texte.trim().slice(0, 14)}` : ''}`)));
    outilsLoupe.hidden = choisie < 0;
    if (choisie >= 0) {
      const l = loupes[choisie];
      if (document.activeElement !== champTexte) champTexte.value = l.texte || '';
      segOu.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.ou === l.ou)));
      cTaille.maj(l); cZoom.maj(l);
    }
    aide.textContent = !loupes.length ? 'Touche un défaut sur la photo pour y mettre une loupe.'
      : loupes.length >= MAX ? `Maximum ${MAX} loupes. Glisse une bulle ou son point pour la déplacer.`
        : 'Touche un autre défaut pour ajouter une loupe. Glisse une bulle ou son point pour la déplacer.';
  }

  /* ----- Toucher : choisir, déplacer, ou ajouter ----- */
  const versImage = (e) => { const r = vue.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  let geste = null;
  vue.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const [x, y] = versImage(e);
    const placees = placerLoupes(loupes, W, H);
    const k = vue.getBoundingClientRect().width / W;             // px écran par px image
    const marge = 14 / k;                                         // tolérance du doigt
    let cible = null;
    for (let i = placees.length - 1; i >= 0 && !cible; i--) {
      const l = placees[i];
      if (Math.hypot((x - l.x) * W, (y - l.y) * H) <= Math.max(u * l.t / l.z, marge)) cible = { i, quoi: 'point' };
      else if (Math.hypot((x - l.bx) * W, (y - l.by) * H) <= u * l.t) cible = { i, quoi: 'bulle' };
    }
    if (!cible) {
      if (loupes.length >= MAX) return;
      loupes.push({ ...LOUPE_DEFAUT, ...(loupes[choisie] ? { t: loupes[choisie].t, z: loupes[choisie].z, ou: loupes[choisie].ou } : {}), x, y, texte: '' });
      choisie = loupes.length - 1;
      maj();
      return;
    }
    choisie = cible.i;
    loupes = placees.map((l) => ({ ...l }));            // positions figées pendant le geste
    vue.setPointerCapture(e.pointerId);
    const l = loupes[choisie];
    geste = { quoi: cible.quoi, dx: cible.quoi === 'bulle' ? l.bx - x : l.x - x, dy: cible.quoi === 'bulle' ? l.by - y : l.y - y };
    maj();
  });
  vue.addEventListener('pointermove', (e) => {
    if (!geste) return;
    const [x, y] = versImage(e);
    const nx = Math.min(1, Math.max(0, x + geste.dx)), ny = Math.min(1, Math.max(0, y + geste.dy));
    Object.assign(loupes[choisie], geste.quoi === 'bulle' ? { bx: nx, by: ny } : { x: nx, y: ny });
    maj();
  });
  const fin = () => { geste = null; };
  vue.addEventListener('pointerup', fin); vue.addEventListener('pointercancel', fin);

  async function fermer(valider) {
    if (valider) await modifierReglages(objetId, photoId, { loupes: loupes.map((l) => ({ ...l })), loupe: null }, loupes.length ? 'Loupes' : 'Retirer les loupes');
    dialogue.close(); dialogue.remove();
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); fermer(false); });
  document.body.append(dialogue);
  dialogue.showModal();
  maj();
}
