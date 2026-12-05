/* Placer les spots de lumière : toucher la photo ajoute un spot, on le glisse pour le déplacer.
   Chaque spot : rond ou directionnel (faisceau en cône qu'on oriente avec sa poignée de visée),
   taille (portée), force, couleur, ouverture du faisceau. Aperçu fidèle (vrai rendu, en petit). */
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
  const cTaille = curseur('r', 'Taille / portée', 0.1, 1.6, 0.01, (v) => `${Math.round(v * 100)} %`);
  const cDir = curseur('dir', 'Direction', 0, 359, 1, (v) => `${Math.round(v)}°`);
  const cOuv = curseur('ouverture', 'Ouverture du faisceau', 6, 120, 1, (v) => `${Math.round(v)}°`);
  const segType = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Type de spot' },
    h('button', { type: 'button', role: 'radio', 'data-type': 'rond', onclick: () => changerType(false) }, '◯ Rond'),
    h('button', { type: 'button', role: 'radio', 'data-type': 'dir', onclick: () => changerType(true) }, '◢ Directionnel'));
  const reglagesDir = h('div', { class: 'spots-dir' }, cDir, cOuv);
  const cForce = curseur('force', 'Force', 0.05, 1, 0.01, (v) => `${Math.round(v * 100)} %`);
  const couleurs = h('div', { class: 'couleurs', role: 'radiogroup', 'aria-label': 'Couleur de la lumière' },
    ...COULEURS_LUMIERE.map(([c, lib]) => h('button', { type: 'button', role: 'radio', class: 'couleur', style: `--c:${c}`, 'data-c': c, title: lib, 'aria-label': lib,
      onclick: () => { if (choisi >= 0) { spots[choisi].couleur = c; maj(); } } })));
  const outils = h('div', { class: 'editeur-groupe' }, h('span', { class: 'titre-groupe' }, 'Spot choisi'), segType, reglagesDir, cTaille, cForce, couleurs,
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
  /* Taille affichée de la photo (pour les angles, qui se mesurent en pixels). */
  const taille = () => { const r = apercu.getBoundingClientRect(); return [r.width || 1, r.height || 1]; };
  const angleVers = (s, x, y) => { const [W, H] = taille(); return ((Math.atan2((y - s.y) * H, (x - s.x) * W) * 180) / Math.PI + 360) % 360; };
  /* Poignée de visée : à une petite distance de la source, dans la direction du faisceau. */
  function visee(s) {
    const [W, H] = taille();
    const L = Math.max(46, Math.min(0.32 * s.r * Math.max(W, H), 0.3 * Math.max(W, H)));
    const a = (s.dir * Math.PI) / 180;
    return { x: s.x + (L * Math.cos(a)) / W, y: s.y + (L * Math.sin(a)) / H, L };
  }
  function changerType(directionnel) {
    const s = spots[choisi]; if (!s) return;
    if (directionnel && s.dir == null) {
      s.dir = Math.round(angleVers(s, 0.5, 0.55));
      s.ouverture = s.ouverture ?? 40;
      s.r = Math.max(s.r, 0.9);
    } else if (!directionnel) s.dir = null;
    maj();
  }
  function maj() {
    const els = [];
    spots.forEach((s, i) => {
      const style = `left:${s.x * 100}%;top:${s.y * 100}%;--c:${s.couleur || '#fff'}`;
      if (s.dir != null) {
        const v = visee(s);
        // faisceau : axe et bords du cône
        for (const [d, cls] of [[0, 'axe'], [-(s.ouverture ?? 40) / 2, 'bord'], [(s.ouverture ?? 40) / 2, 'bord']]) {
          els.push(h('span', { class: `spot-faisceau ${cls}`, style: `${style};width:${v.L * (cls === 'axe' ? 1 : 1.25)}px;transform:rotate(${s.dir + d}deg)` }));
        }
        els.push(h('span', { class: 'spot-visee', 'data-i': i, title: 'Tire pour orienter le faisceau', 'aria-selected': String(i === choisi), style: `left:${v.x * 100}%;top:${v.y * 100}%;--c:${s.couleur || '#fff'}` }));
      }
      els.push(h('span', { class: `spot-poignee${s.dir != null ? ' directionnel' : ''}`, 'data-i': i, 'aria-selected': String(i === choisi), style }));
    });
    calque.replaceChildren(...els);
    outils.classList.toggle('inactif', choisi < 0);
    outils.querySelectorAll('button, input').forEach((el) => { el.disabled = choisi < 0; });
    if (choisi >= 0) {
      const s = spots[choisi];
      cTaille.maj(s); cForce.maj(s);
      reglagesDir.hidden = s.dir == null;
      if (s.dir != null) { cDir.maj(s); cOuv.maj({ ouverture: s.ouverture ?? 40 }); }
      segType.querySelectorAll('[data-type]').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.type === 'dir') === (s.dir != null))));
      couleurs.querySelectorAll('[data-c]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.c === (s.couleur || '#ffffff'))));
    }
    aide.textContent = !spots.length ? 'Touche la photo là où tu veux un spot de lumière.'
      : `Glisse un spot pour le déplacer (même en dehors de la photo, pour une lumière rasante).${spots[choisi]?.dir != null ? ' Tire la petite poignée pour orienter le faisceau.' : ' « Directionnel » pour un faisceau qu’on oriente.'} ${spots.length < MAX ? 'Touche ailleurs pour en ajouter un.' : `Maximum ${MAX}.`}`;
    rendu();
  }

  let geste = null;
  const pos = (ev) => { const r = apercu.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
  scene.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const [x, y] = pos(ev);
    const viseur = ev.target.closest('.spot-visee');
    if (viseur) {
      choisi = Number(viseur.dataset.i);
      scene.setPointerCapture(ev.pointerId);
      geste = { viser: true };
      maj(); return;
    }
    const cible = ev.target.closest('.spot-poignee');
    if (cible) choisi = Number(cible.dataset.i);
    else if (x >= -0.2 && x <= 1.2 && y >= -0.2 && y <= 1.2 && spots.length < MAX) {
      const modele = spots[choisi] || { r: 0.5, force: 0.45, couleur: '#fff1d6' };
      const nouveau = { x, y, r: modele.r, force: modele.force, couleur: modele.couleur };
      if (modele.dir != null) { nouveau.ouverture = modele.ouverture ?? 40; nouveau.dir = 0; nouveau.dir = Math.round(angleVers(nouveau, 0.5, 0.55)); }
      spots.push(nouveau);
      choisi = spots.length - 1;
    } else { maj(); return; }
    scene.setPointerCapture(ev.pointerId);
    geste = { dx: spots[choisi].x - x, dy: spots[choisi].y - y };
    maj();
  });
  scene.addEventListener('pointermove', (ev) => {
    if (!geste) return;
    const [x, y] = pos(ev);
    if (geste.viser) { spots[choisi].dir = Math.round(angleVers(spots[choisi], x, y)); maj(); return; }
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
