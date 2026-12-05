/* Outil « Recadrer », façon Photoshop, en plein écran :
   cadre à poignées (déplacer, agrandir), proportions (libre, 1:1, 4:3…), rotation par quart de tour,
   redressement fin (-45° à 45°), miroirs. Non destructif : tout est rangé dans les réglages de la photo.
   Deux façons de recadrer :
   - « la photo retouchée » : on coupe la photo finale (fond, éclairage, objets placés compris) → réglage « final »,
   - « la photo d'origine » : on coupe la photo de départ, avant détourage et retouches → rot90, recadre… */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import { reglagesDe, apercuTransforme, apercuRetouche, transformer, CADRES } from './rendu.js';
import { modifierReglages } from './photos.js';
import { icone } from '../ui/icones.js';

const PROPORTIONS = [['libre', 'Libre', null], ['original', 'Original', 'orig'], ...Object.entries(CADRES).filter(([k]) => k !== 'original').map(([k, c]) => [k, k, c.ratio])];

const PREF_MODE = 'my-studio-recadrer-mode';
const ENTIER = { x: 0, y: 0, l: 1, h: 1 };
const etatDepuis = (src, cadre) => ({
  t: { rot90: src?.rot90 || 0, redresser: src?.redresser || 0, miroirH: !!src?.miroirH, miroirV: !!src?.miroirV },
  boite: src?.recadre ? { ...src.recadre } : { ...ENTIER },
  proportion: src?.recadre && cadre && CADRES[cadre]?.ratio ? cadre : 'libre',
});

export async function ouvrirRecadrage(objetId, photoId) {
  const depart = reglagesDe(depot.obtenirObjet(objetId), photoId);
  const etats = {
    origine: etatDepuis(depart, depart.cadre),
    retouchee: etatDepuis(depart.final, depart.final?.proportion),
  };
  const origineDepart = JSON.stringify(etats.origine);
  let mode = depart.final ? 'retouchee' : (localStorage.getItem(PREF_MODE) || (depart.detoure ? 'retouchee' : 'origine'));
  if (!etats[mode]) mode = 'origine';
  // raccourcis vers l'état du mode affiché
  let t, boite, proportion;
  const charger = () => ({ t, boite, proportion } = etats[mode]);
  const ranger = () => { etats[mode] = { t, boite, proportion }; };
  charger();
  let image = null;   // image affichée (tournée, sans la zone gardée)
  let base = null, cleBase = '';   // photo retouchée, avant le recadrage final

  /* Réglages « photo d'origine » tels qu'ils seront enregistrés. */
  const reglagesOrigine = () => {
    const e = etats.origine;
    const full = e.boite.l > 0.999 && e.boite.h > 0.999;
    const rc = e.proportion !== 'libre' && e.proportion !== 'original' ? e.proportion : null;
    return { ...e.t, recadre: full ? null : { ...e.boite }, cadre: rc || 'original', zoom: 1, decalX: 0, decalY: 0 };
  };
  const origineModifiee = () => JSON.stringify(etats.origine) !== origineDepart;

  const vue = h('canvas', { class: 'recadrage-vue' });
  const cadre = h('div', { class: 'recadrage-cadre' },
    ...['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((p) => h('span', { class: `poignee-r p-${p}`, 'data-p': p })),
    h('span', { class: 'tiers' }));
  const scene = h('div', { class: 'recadrage-scene' }, h('div', { class: 'recadrage-support' }, vue, cadre));
  const segProp = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Proportions' },
    ...PROPORTIONS.map(([k, lib]) => h('button', { type: 'button', role: 'radio', 'data-k': k, onclick: () => { proportion = k; contraindre(); majTout(); } }, lib)));
  const valRedresser = h('output', {});
  const redresser = h('input', { type: 'range', min: -45, max: 45, step: 0.5, value: t.redresser, 'aria-label': 'Redresser',
    oninput: (e) => { t.redresser = Number(e.target.value); rafraichirImage(); } });
  const segMode = h('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Que recadrer ?' },
    ...[['retouchee', 'La photo retouchée'], ['origine', 'La photo d’origine']].map(([k, lib]) =>
      h('button', { type: 'button', role: 'radio', 'data-mode': k, onclick: () => changerMode(k) }, lib)));
  const aideMode = h('p', { class: 'editeur-aide' });
  const bt = (ico, titre, fn) => h('button', { class: 'btn-ico', type: 'button', title: titre, 'aria-label': titre, html: icone(ico), onclick: fn });

  const dialogue = h('dialog', { class: 'editeur recadrage', 'aria-label': 'Recadrer' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Recadrer'),
      h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider')),
    scene,
    h('footer', { class: 'editeur-outils' },
      h('div', { class: 'recadrage-mode' }, h('span', { class: 'etiquette' }, 'Recadrer :'), segMode, aideMode),
      segProp,
      h('div', { class: 'rangee' },
        bt('annuler', 'Tourner à gauche', () => { t.rot90 = (t.rot90 + 3) % 4; tournerBoite(-1); rafraichirImage(); }),
        bt('retablir', 'Tourner à droite', () => { t.rot90 = (t.rot90 + 1) % 4; tournerBoite(1); rafraichirImage(); }),
        h('button', { class: 'btn petit', type: 'button', onclick: () => { t.miroirH = !t.miroirH; boite.x = 1 - boite.x - boite.l; rafraichirImage(); } }, '⇋ Miroir'),
        h('button', { class: 'btn petit', type: 'button', onclick: () => { t.miroirV = !t.miroirV; boite.y = 1 - boite.y - boite.h; rafraichirImage(); } }, '⇵ Miroir'),
        h('button', { class: 'btn petit', type: 'button', onclick: () => { Object.assign(t, { rot90: 0, redresser: 0, miroirH: false, miroirV: false }); redresser.value = 0; boite = { ...ENTIER }; proportion = 'libre'; rafraichirImage(); } }, 'Tout réinitialiser')),
      h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, 'Redresser', valRedresser), redresser)));

  /* Les quarts de tour font aussi tourner la zone gardée. */
  function tournerBoite(sens) {
    const { x, y, l, h: hh } = boite;
    boite = sens > 0 ? { x: 1 - y - hh, y: x, l: hh, h: l } : { x: y, y: 1 - x - l, l: hh, h: l };
  }

  const ratioCible = () => {
    if (proportion === 'libre') return null;
    if (proportion === 'original') return image ? image.width / image.height : null;
    return CADRES[proportion].ratio;
  };
  /* Ajuste la zone à la proportion choisie (la plus grande possible, centrée sur l'actuelle). */
  function contraindre() {
    const rc = ratioCible(); if (!rc || !image) return;
    const ri = image.width / image.height;
    let l = boite.l, hh = (boite.l * ri) / rc;
    if (hh > 1) { hh = 1; l = (rc / ri); }
    if (l > 1) { l = 1; hh = ri / rc; }
    const cx = boite.x + boite.l / 2, cy = boite.y + boite.h / 2;
    boite = borner({ x: cx - l / 2, y: cy - hh / 2, l, h: hh });
  }
  const borner = (b) => {
    const l = Math.min(1, Math.max(0.03, b.l)), hh = Math.min(1, Math.max(0.03, b.h));
    return { l, h: hh, x: Math.min(1 - l, Math.max(0, b.x)), y: Math.min(1 - hh, Math.max(0, b.y)) };
  };

  function changerMode(k) {
    if (k === mode) return;
    ranger(); mode = k; charger();
    localStorage.setItem(PREF_MODE, k);
    redresser.value = t.redresser;
    rafraichirImage();
  }

  /* Photo retouchée (recalculée seulement si le recadrage d'origine a changé). */
  async function photoRetouchee() {
    const r = { ...depart, ...(origineModifiee() ? reglagesOrigine() : {}) };
    const cle = JSON.stringify(r);
    if (cle !== cleBase) { base = await apercuRetouche(photoId, r, 1400); cleBase = cle; }
    return base;
  }

  let numero = 0;
  async function rafraichirImage() {
    valRedresser.textContent = `${t.redresser > 0 ? '+' : ''}${String(t.redresser).replace('.', ',')}°`;
    segMode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    aideMode.textContent = mode === 'retouchee'
      ? 'Tu coupes la photo finale, telle qu’elle est maintenant (fond, éclairage, objets placés).'
      : 'Tu coupes la photo de départ, avant le détourage et les retouches.';
    const n = ++numero;
    const img = mode === 'retouchee' ? transformer(await photoRetouchee(), t, { avecRecadre: false }) : await apercuTransforme(photoId, t, 1400);
    if (n !== numero) return;   // une demande plus récente est passée
    image = img;
    vue.width = image.width; vue.height = image.height;
    vue.getContext('2d').drawImage(image, 0, 0);
    contraindre();
    majTout();
  }

  function majTout() {
    segProp.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === proportion)));
    cadre.classList.toggle('contraint', !!ratioCible());
    // Taille d'affichage : la photo tient dans la scène
    if (!image) return;
    const r = scene.getBoundingClientRect();
    const k = Math.min((r.width - 32) / image.width, (r.height - 32) / image.height);
    const support = scene.firstChild;
    support.style.width = `${image.width * k}px`; support.style.height = `${image.height * k}px`;
    Object.assign(cadre.style, { left: `${boite.x * 100}%`, top: `${boite.y * 100}%`, width: `${boite.l * 100}%`, height: `${boite.h * 100}%` });
  }

  /* Glisser : dans le cadre = déplacer ; sur une poignée = redimensionner. */
  let geste = null;
  cadre.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    cadre.setPointerCapture(e.pointerId);
    geste = { p: e.target.dataset.p || 'deplacer', x: e.clientX, y: e.clientY, b: { ...boite }, rect: vue.getBoundingClientRect() };
  });
  cadre.addEventListener('pointermove', (e) => {
    if (!geste) return;
    const dx = (e.clientX - geste.x) / geste.rect.width, dy = (e.clientY - geste.y) / geste.rect.height;
    const b = { ...geste.b };
    if (geste.p === 'deplacer') { b.x += dx; b.y += dy; boite = borner(b); majTout(); return; }
    const p = geste.p;
    if (p.includes('w')) { b.x += dx; b.l -= dx; }
    if (p.includes('e')) b.l += dx;
    if (p.includes('n')) { b.y += dy; b.h -= dy; }
    if (p.includes('s')) b.h += dy;
    const rc = ratioCible();
    if (rc) {
      // proportion imposée : la hauteur suit la largeur
      const ri = image.width / image.height;
      const nh = (b.l * ri) / rc;
      if (p.includes('n')) b.y += b.h - nh;
      b.h = nh;
    }
    if (b.x < 0) { b.l += b.x; b.x = 0; }
    if (b.y < 0) { b.h += b.y; b.y = 0; }
    if (b.x + b.l > 1) b.l = 1 - b.x;
    if (b.y + b.h > 1) b.h = 1 - b.y;
    if (b.l < 0.03 || b.h < 0.03) return;
    boite = b; majTout();
  });
  const fin = () => { geste = null; };
  cadre.addEventListener('pointerup', fin); cadre.addEventListener('pointercancel', fin);

  async function fermer(valider) {
    if (valider) {
      ranger();
      const e = etats.retouchee;
      const full = e.boite.l > 0.999 && e.boite.h > 0.999;
      const tourne = e.t.rot90 || e.t.redresser || e.t.miroirH || e.t.miroirV;
      const patch = { final: full && !tourne ? null : { ...e.t, recadre: full ? null : { ...e.boite }, proportion: e.proportion } };
      if (origineModifiee()) Object.assign(patch, reglagesOrigine());
      await modifierReglages(objetId, photoId, patch, 'Recadrer');
    }
    removeEventListener('resize', majTout);
    dialogue.close(); dialogue.remove();
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); fermer(false); });
  addEventListener('resize', majTout);
  document.body.append(dialogue);
  dialogue.showModal();
  await rafraichirImage();
}
