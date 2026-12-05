/* Placer les spots de lumière : toucher la photo ajoute un spot, on le glisse pour le déplacer.
   Chaque spot : taille, force, couleur. Aperçu fidèle (vrai rendu, en petit). */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import { reglagesDe, rendre } from './rendu.js';
import { modifierReglages } from './photos.js';
import { lireEclairage, COULEURS_LUMIERE } from './eclairage.js';
import { icone } from '../ui/icones.js';

const MAX = 6;

export async function ouvrirSpots(objetId, photoId) {
  const r0 = reglagesDe(depot.obtenirObjet(objetId), photoId);
  const e0 = lireEclairage(r0);
  let spots = (e0.spots || []).map((s) => ({ ...s }));
  let choisi = spots.length - 1;

  const apercu = h('img', { class: 'spots-apercu', alt: 'Aperçu de l’éclairage', draggable: false });
  const calque = h('div', { class: 'spots-calque' });
  const support = h('div', { class: 'spots-support' }, apercu, calque);
  const scene = h('div', { class: 'recadrage-scene spots-scene' }, support);
  const curseur = (cle, lib, min, max, pas, aff) => {
    const sortie = h('output');
    const entree = h('input', { type: 'range', min, max, step: pas, 'aria-label': lib, oninput: (ev) => { if (choisi >= 0) { spots[choisi][cle] = Number(ev.target.value); maj(); } } });
    const el = h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, lib, sortie), entree);
    el.maj = (s) => { entree.value = s[cle]; sortie.textContent = aff(s[cle]); };
    return el;
  };
  const cTaille = curseur('r', 'Taille', 0.1, 1.2, 0.01, (v) => `${Math.round(v * 100)} %`);
  const cForce = curseur('force', 'Force', 0.05, 1, 0.01, (v) => `${Math.round(v * 100)} %`);
  const couleurs = h('div', { class: 'couleurs', role: 'radiogroup', 'aria-label': 'Couleur de la lumière' },
    ...COULEURS_LUMIERE.map(([c, lib]) => h('button', { type: 'button', role: 'radio', class: 'couleur', style: `--c:${c}`, 'data-c': c, title: lib, 'aria-label': lib,
      onclick: () => { if (choisi >= 0) { spots[choisi].couleur = c; maj(); } } })));
  const outils = h('div', { class: 'editeur-groupe' }, h('span', { class: 'titre-groupe' }, 'Spot choisi'), cTaille, cForce, couleurs,
    h('button', { class: 'btn petit', type: 'button', onclick: () => { spots.splice(choisi, 1); choisi = spots.length - 1; maj(); } }, h('span', { html: icone('corbeille', 16) }), 'Supprimer'));
  const aide = h('p', { class: 'editeur-aide' });

  const dialogue = h('dialog', { class: 'editeur recadrage spots', 'aria-label': 'Spots de lumière' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Spots de lumière'),
      h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider')),
    scene,
    h('footer', { class: 'editeur-outils' }, outils, aide));

  /* Rendu en petit, un à la fois (le dernier demandé gagne) */
  let enCours = false, encore = false, ancienneUrl = null;
  async function rendu() {
    if (enCours) { encore = true; return; }
    enCours = true;
    try {
      const c = await rendre(photoId, { ...r0, eclairage: { ...e0, spots } }, { tailleMax: 900 });
      const url = URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }));
      apercu.src = url;
      if (ancienneUrl) URL.revokeObjectURL(ancienneUrl);
      ancienneUrl = url;
    } finally {
      enCours = false;
      if (encore) { encore = false; rendu(); }
    }
  }
  function maj() {
    calque.replaceChildren(...spots.map((s, i) => h('span', {
      class: 'spot-poignee', 'data-i': i, 'aria-selected': String(i === choisi),
      style: `left:${s.x * 100}%;top:${s.y * 100}%;--c:${s.couleur || '#fff'};--r:${s.r * 100}%`,
    })));
    outils.classList.toggle('inactif', choisi < 0);
    outils.querySelectorAll('button, input').forEach((el) => { el.disabled = choisi < 0; });
    if (choisi >= 0) {
      cTaille.maj(spots[choisi]); cForce.maj(spots[choisi]);
      couleurs.querySelectorAll('[data-c]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.c === (spots[choisi].couleur || '#ffffff'))));
    }
    aide.textContent = !spots.length ? 'Touche la photo là où tu veux un spot de lumière.'
      : `Glisse un spot pour le déplacer (même en dehors de la photo, pour une lumière rasante). ${spots.length < MAX ? 'Touche ailleurs pour en ajouter un.' : `Maximum ${MAX}.`}`;
    rendu();
  }

  let geste = null;
  const pos = (ev) => { const r = apercu.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
  scene.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const [x, y] = pos(ev);
    const cible = ev.target.closest('.spot-poignee');
    if (cible) choisi = Number(cible.dataset.i);
    else if (x >= -0.2 && x <= 1.2 && y >= -0.2 && y <= 1.2 && spots.length < MAX) {
      const modele = spots[choisi] || { r: 0.5, force: 0.45, couleur: '#fff1d6' };
      spots.push({ x, y, r: modele.r, force: modele.force, couleur: modele.couleur });
      choisi = spots.length - 1;
    } else { maj(); return; }
    scene.setPointerCapture(ev.pointerId);
    geste = { dx: spots[choisi].x - x, dy: spots[choisi].y - y };
    maj();
  });
  scene.addEventListener('pointermove', (ev) => {
    if (!geste) return;
    const [x, y] = pos(ev);
    spots[choisi].x = Math.max(-0.3, Math.min(1.3, x + geste.dx));
    spots[choisi].y = Math.max(-0.3, Math.min(1.3, y + geste.dy));
    maj();
  });
  const fin = () => { geste = null; };
  scene.addEventListener('pointerup', fin); scene.addEventListener('pointercancel', fin);

  async function fermer(valider) {
    if (valider) await modifierReglages(objetId, photoId, { eclairage: { ...lireEclairage(reglagesDe(depot.obtenirObjet(objetId), photoId)), spots } }, 'Spots de lumière');
    if (ancienneUrl) URL.revokeObjectURL(ancienneUrl);
    dialogue.close(); dialogue.remove();
  }
  dialogue.addEventListener('cancel', (ev) => { ev.preventDefault(); fermer(false); });
  document.body.append(dialogue);
  dialogue.showModal();
  maj();
}
