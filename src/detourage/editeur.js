/* Détourage à la main, en plein écran :
   - Pinceau « Garder » / « Enlever » pour corriger le détourage automatique,
   - Lasso, rectangle, carré, ellipse, rond : délimiter une zone à garder ou à enlever,
   - Baguette magique : touche une zone de couleur proche (un fond uni) pour l'enlever ou la garder.
   Deux doigts (ou la molette) pour zoomer et se déplacer. Annuler / rétablir propres à l'éditeur.
   « Valider » enregistre le nouveau masque ; l'opération entière s'annule ensuite avec Ctrl+Z. */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import { oublierMasque, reglagesDe } from '../photos/rendu.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { detourer } from './moteur.js';

const TAILLE_TRAVAIL = 2048;   // plus grand côté du masque modifié
const MAX_ETAPES = 20;

/* Enregistre un nouveau masque (annulable) et force le nouveau rendu de la photo. */
export async function enregistrerMasque(objetId, photoId, nouveau, libelle = 'Détourage à la main') {
  const ancien = (await depot.lirePhoto(photoId))?.masque || null;
  const reglagesAvant = depot.obtenirObjet(objetId)?.reglagesPhotos || {};
  const poser = async (masque, reglages) => {
    await depot.majPhoto(photoId, { masque });
    oublierMasque(photoId);
    await depot.majObjet(objetId, { reglagesPhotos: reglages });
  };
  const apres = { ...reglagesAvant, [photoId]: { ...(reglagesAvant[photoId] || {}), detoure: true, masqueV: Date.now() } };
  await historique.executer({
    libelle,
    faire: () => poser(nouveau, apres),
    // masqueV différent : les aperçus en mémoire ne resservent pas l'ancien rendu
    defaire: () => poser(ancien, { ...reglagesAvant, [photoId]: { ...(reglagesAvant[photoId] || {}), masqueV: Date.now() } }),
  });
}

/* Damier gris clair : montre les zones enlevées. */
function motifDamier(ctx) {
  const c = new OffscreenCanvas(24, 24);
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 24, 24);
  x.fillStyle = '#d9d9d9'; x.fillRect(0, 0, 12, 12); x.fillRect(12, 12, 12, 12);
  return ctx.createPattern(c, 'repeat');
}

/* Sélection par couleur proche, d'un seul tenant, à partir d'un point (remplissage par lignes). */
function zoneMagique(donnees, l, hh, x0, y0, tolerance) {
  const d = donnees.data;
  const res = new Uint8Array(l * hh);
  const i0 = (y0 * l + x0) * 4;
  const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2];
  const seuil = (tolerance * 4.4) ** 2;     // tolérance 0–100 → distance de couleur
  const proche = (p) => { const i = p * 4; const dr = d[i] - r0, dg = d[i + 1] - g0, db = d[i + 2] - b0; return dr * dr + dg * dg + db * db <= seuil; };
  const pile = [x0, y0];
  while (pile.length) {
    const y = pile.pop(), x = pile.pop();
    let g = x;
    while (g >= 0 && !res[y * l + g] && proche(y * l + g)) g--;
    g++;
    let hautOk = false, basOk = false;
    for (let xx = g; xx < l && !res[y * l + xx] && proche(y * l + xx); xx++) {
      res[y * l + xx] = 1;
      if (y > 0) { const p = (y - 1) * l + xx; const ok = !res[p] && proche(p); if (ok && !hautOk) pile.push(xx, y - 1); hautOk = ok; }
      if (y < hh - 1) { const p = (y + 1) * l + xx; const ok = !res[p] && proche(p); if (ok && !basOk) pile.push(xx, y + 1); basOk = ok; }
    }
  }
  return res;
}

export async function ouvrirEditeur(objetId, photoId) {
  const enreg = await depot.lirePhoto(photoId);
  if (!enreg) return;
  const source = await createImageBitmap(enreg.image);
  const k = Math.min(1, TAILLE_TRAVAIL / Math.max(source.width, source.height));
  const L = Math.round(source.width * k), H = Math.round(source.height * k);

  const photo = new OffscreenCanvas(L, H);
  const pc = photo.getContext('2d', { willReadFrequently: true });
  pc.drawImage(source, 0, 0, L, H);
  source.close();
  let pixels = null;   // lu à la première utilisation de la baguette

  const masque = new OffscreenCanvas(L, H);
  const mc = masque.getContext('2d');
  const avaitMasque = !!enreg.masque;
  if (avaitMasque) {
    const m = await createImageBitmap(enreg.masque);
    mc.drawImage(m, 0, 0, L, H);
    m.close();
  }
  const compo = new OffscreenCanvas(L, H);
  const cc = compo.getContext('2d');

  /* ----- Interface ----- */
  const vue = h('canvas', { class: 'editeur-vue', width: L, height: H });
  const vc = vue.getContext('2d');
  const damier = motifDamier(vc);
  const curseurPinceau = h('div', { class: 'editeur-pinceau', hidden: true });
  const scene = h('div', { class: 'editeur-scene' }, vue, curseurPinceau);
  const aide = h('p', { class: 'editeur-aide' });

  let outil = avaitMasque ? 'pinceau' : 'lasso';
  let mode = avaitMasque ? 'enlever' : 'garder';
  let taille = 40;           // en pixels d'écran
  let tolerance = 20;
  let modifie = false;

  const seg = (nom, choix, surChoix) => h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': nom },
    ...choix.map(([k2, lib, ico]) => h('button', { type: 'button', role: 'radio', 'data-v': k2, onclick: () => { surChoix(k2); majBarre(); } },
      ico ? h('span', { html: icone(ico, 16) }) : null, lib)));
  const segOutil = seg('Outil', [['pinceau', 'Pinceau', 'pinceau'], ['lasso', 'Lasso', 'lasso'], ['rect', 'Rectangle', 'rect'], ['carre', 'Carré', 'carre'],
    ['ellipse', 'Ellipse', 'ellipse'], ['rond', 'Rond', 'rond'], ['baguette', 'Baguette', 'baguette']], (v) => { outil = v; });
  const FORMES = ['lasso', 'rect', 'carre', 'ellipse', 'rond'];
  /* Contour d'une forme tracée de « debut » à « fin » (carré et rond : côtés égaux). */
  function polygone(outilF, [x0, y0], [x1, y1]) {
    let l = x1 - x0, hh = y1 - y0;
    if (outilF === 'carre' || outilF === 'rond') { const c = Math.max(Math.abs(l), Math.abs(hh)); l = Math.sign(l || 1) * c; hh = Math.sign(hh || 1) * c; }
    if (outilF === 'rect' || outilF === 'carre') return [[x0, y0], [x0 + l, y0], [x0 + l, y0 + hh], [x0, y0 + hh]];
    const cx = x0 + l / 2, cy = y0 + hh / 2, pts = [];
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; pts.push([cx + Math.cos(a) * l / 2, cy + Math.sin(a) * hh / 2]); }
    return pts;
  }
  let debutForme = null;
  /* Garder = ajouter la zone ; Enlever = la retirer ; Seulement ici = tout enlever autour (comme recadrer la sélection). */
  const operation = (zone = true) => (mode === 'enlever' ? 'destination-out' : mode === 'seulement' && zone ? 'destination-in' : 'source-over');
  const segMode = seg('Action', [['seulement', 'Garder seulement ça', 'recadrer'], ['enlever', 'Enlever', 'gomme'], ['garder', 'Rajouter', 'plus']], (v) => { mode = v; majBarre(); });
  const valeur = h('output', {});
  const reglette = h('input', { type: 'range', 'aria-label': 'Taille', oninput: (e) => {
    if (outil === 'baguette') tolerance = Number(e.target.value); else taille = Number(e.target.value);
    majBarre();
  } });
  const btAnnuler = h('button', { class: 'btn-ico', type: 'button', title: 'Annuler (Ctrl+Z)', 'aria-label': 'Annuler', html: icone('annuler'), onclick: () => annulerEtape() });
  const btRetablir = h('button', { class: 'btn-ico', type: 'button', title: 'Rétablir (Ctrl+Y)', 'aria-label': 'Rétablir', html: icone('retablir'), onclick: () => retablirEtape() });

  const dialogue = h('dialog', { class: 'editeur', 'aria-label': 'Détourage à la main' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Détourage à la main'),
      h('div', { class: 'rangee' }, btAnnuler, btRetablir,
        h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider'))),
    scene,
    h('footer', { class: 'editeur-outils' },
      segOutil, segMode,
      h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, h('span', { class: 'lib-reglette' }), valeur), reglette),
      h('div', { class: 'rangee' },
        h('button', { class: 'btn petit', type: 'button', onclick: () => { etape(); mc.globalCompositeOperation = 'source-over'; mc.fillStyle = '#fff'; mc.fillRect(0, 0, L, H); dessiner(); } }, 'Tout garder'),
        h('button', { class: 'btn petit', type: 'button', onclick: () => { etape(); mc.clearRect(0, 0, L, H); dessiner(); } }, 'Tout enlever'),
        h('button', { class: 'btn petit', type: 'button', onclick: (e) => auto(e.currentTarget) }, h('span', { html: icone('baguette', 16) }), 'Détourage auto'),
        h('button', { class: 'btn petit', type: 'button', onclick: () => cadrer() }, 'Voir tout')),
      aide));

  function majBarre() {
    segOutil.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === outil)));
    segMode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === mode)));
    const baguette = outil === 'baguette';
    dialogue.querySelector('.editeur-reglette').hidden = FORMES.includes(outil);
    dialogue.querySelector('.lib-reglette').textContent = baguette ? 'Tolérance' : 'Taille du pinceau';
    Object.assign(reglette, baguette ? { min: 1, max: 80, step: 1 } : { min: 4, max: 160, step: 1 });
    reglette.value = baguette ? tolerance : taille;
    valeur.textContent = baguette ? tolerance : `${taille} px`;
    const quoi = mode === 'enlever' ? 'à enlever' : mode === 'seulement' ? 'à garder (tout le reste sera enlevé)' : 'à garder (ajoutée à ce qui est déjà gardé)';
    aide.textContent = {
      pinceau: mode === 'enlever' ? 'Peins sur ce que tu veux enlever.' : 'Peins sur ce que tu veux garder.',
      lasso: `Entoure la zone ${quoi}, puis lâche.`,
      rect: `Trace un rectangle sur la zone ${quoi}.`,
      carre: `Trace un carré sur la zone ${quoi}.`,
      ellipse: `Trace une ellipse sur la zone ${quoi}.`,
      rond: `Trace un rond sur la zone ${quoi}.`,
      baguette: `Touche une zone de couleur unie ${quoi}.`,
    }[outil] + ' Deux doigts ou la molette pour zoomer.';
    btAnnuler.disabled = !pileAnnuler.length;
    btRetablir.disabled = !pileRetablir.length;
    vue.style.cursor = outil === 'pinceau' ? 'none' : 'crosshair';
  }

  /* ----- Affichage : photo pâle + objet gardé net sur damier ----- */
  let lassoPoints = null;
  let rafPrevu = false;
  function dessiner() {
    if (rafPrevu) return;
    rafPrevu = true;
    requestAnimationFrame(() => {
      rafPrevu = false;
      vc.globalAlpha = 1;
      vc.fillStyle = damier; vc.fillRect(0, 0, L, H);
      // Zones enlevées : photo pâle teintée de rouge (comme le « masque rapide » de Photoshop)
      vc.globalAlpha = 0.45; vc.drawImage(photo, 0, 0);
      vc.globalAlpha = 1; vc.fillStyle = 'rgba(220,38,38,.28)'; vc.fillRect(0, 0, L, H);
      cc.globalCompositeOperation = 'copy'; cc.drawImage(masque, 0, 0);
      cc.globalCompositeOperation = 'source-in'; cc.drawImage(photo, 0, 0);
      vc.drawImage(compo, 0, 0);
      if (lassoPoints?.length > 1) {
        vc.save();
        vc.lineWidth = 2 / echelleEcran(); vc.setLineDash([8 / echelleEcran(), 6 / echelleEcran()]);
        vc.strokeStyle = mode === 'enlever' ? '#dc2626' : '#16a34a';
        vc.fillStyle = mode === 'enlever' ? 'rgba(220,38,38,.18)' : 'rgba(22,163,74,.18)';
        vc.beginPath(); lassoPoints.forEach(([x, y], i) => (i ? vc.lineTo(x, y) : vc.moveTo(x, y))); vc.closePath();
        vc.fill(); vc.stroke(); vc.restore();
      }
    });
  }

  /* ----- Étapes (annuler / rétablir dans l'éditeur) ----- */
  const pileAnnuler = [], pileRetablir = [];
  const copie = () => { const c = new OffscreenCanvas(L, H); c.getContext('2d').drawImage(masque, 0, 0); return c; };
  const remettre = (c) => { mc.globalCompositeOperation = 'copy'; mc.drawImage(c, 0, 0); mc.globalCompositeOperation = 'source-over'; };
  function etape() {
    pileAnnuler.push(copie());
    if (pileAnnuler.length > MAX_ETAPES) pileAnnuler.shift();
    pileRetablir.length = 0;
    modifie = true;
    majBarre();
  }
  function annulerEtape() { if (!pileAnnuler.length) return; pileRetablir.push(copie()); remettre(pileAnnuler.pop()); dessiner(); majBarre(); }
  function retablirEtape() { if (!pileRetablir.length) return; pileAnnuler.push(copie()); remettre(pileRetablir.pop()); dessiner(); majBarre(); }

  /* ----- Zoom et déplacement ----- */
  const vueT = { s: 1, x: 0, y: 0 };
  const appliquerVue = () => { vue.style.transform = `translate(${vueT.x}px, ${vueT.y}px) scale(${vueT.s})`; };
  const echelleEcran = () => vue.getBoundingClientRect().width / L;
  function cadrer() {
    const r = scene.getBoundingClientRect();
    const s = Math.min(r.width / L, r.height / H) * 0.96;
    vueT.s = s; vueT.x = (r.width - L * s) / 2; vueT.y = (r.height - H * s) / 2;
    appliquerVue();
  }
  function zoomer(facteur, cx, cy) {
    const r = scene.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    const s2 = Math.min(Math.max(vueT.s * facteur, 0.05), 20);
    vueT.x = px - (px - vueT.x) * (s2 / vueT.s);
    vueT.y = py - (py - vueT.y) * (s2 / vueT.s);
    vueT.s = s2;
    appliquerVue();
  }
  scene.addEventListener('wheel', (e) => { e.preventDefault(); zoomer(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });

  /* ----- Dessin ----- */
  const pointeurs = new Map();
  let trait = null;          // { dernier: [x, y] } pendant un coup de pinceau
  let pincement = null;
  const versImage = (e) => {
    const r = vue.getBoundingClientRect();
    return [(e.clientX - r.left) * (L / r.width), (e.clientY - r.top) * (H / r.height)];
  };
  function pinceau(de, a) {
    mc.globalCompositeOperation = operation(false);
    mc.strokeStyle = '#fff'; mc.fillStyle = '#fff';
    mc.lineCap = 'round'; mc.lineJoin = 'round';
    mc.lineWidth = taille / echelleEcran();
    mc.beginPath(); mc.moveTo(de[0], de[1]); mc.lineTo(a[0] + 0.01, a[1]); mc.stroke();
    mc.globalCompositeOperation = 'source-over';
  }
  function majCurseur(e) {
    if (outil !== 'pinceau' || e.pointerType === 'touch') { curseurPinceau.hidden = true; return; }
    const r = scene.getBoundingClientRect();
    curseurPinceau.hidden = false;
    Object.assign(curseurPinceau.style, { width: `${taille}px`, height: `${taille}px`, left: `${e.clientX - r.left}px`, top: `${e.clientY - r.top}px` });
    curseurPinceau.dataset.mode = mode;
  }

  scene.addEventListener('pointerdown', (e) => {
    scene.setPointerCapture(e.pointerId);
    pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointeurs.size === 2) {
      // Deux doigts : on abandonne le geste en cours et on passe en zoom / déplacement
      if (trait || lassoPoints) { if (trait) annulerEtape(), pileRetablir.pop(); trait = null; lassoPoints = null; debutForme = null; dessiner(); majBarre(); }
      const [a, b] = [...pointeurs.values()];
      pincement = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
      return;
    }
    if (pointeurs.size > 2 || e.button === 1 || e.button === 2) return;
    const p = versImage(e);
    if (outil === 'pinceau') { etape(); trait = { dernier: p }; pinceau(p, p); dessiner(); }
    else if (outil === 'lasso') { lassoPoints = [p]; }
    else if (FORMES.includes(outil)) { debutForme = p; lassoPoints = polygone(outil, p, p); }
    else if (outil === 'baguette') baguette(p);
  });
  scene.addEventListener('pointermove', (e) => {
    majCurseur(e);
    if (!pointeurs.has(e.pointerId)) return;
    pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pincement && pointeurs.size === 2) {
      const [a, b] = [...pointeurs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      vueT.x += cx - pincement.cx; vueT.y += cy - pincement.cy;
      appliquerVue();
      zoomer(d / pincement.d, cx, cy);
      pincement = { d, cx, cy };
      return;
    }
    const p = versImage(e);
    if (trait) { pinceau(trait.dernier, p); trait.dernier = p; dessiner(); }
    else if (lassoPoints && debutForme) { lassoPoints = polygone(outil, debutForme, p); dessiner(); }
    else if (lassoPoints) { lassoPoints.push(p); dessiner(); }
  });
  const fin = (e) => {
    pointeurs.delete(e.pointerId);
    if (pincement) { if (pointeurs.size < 2) pincement = null; return; }
    if (trait) trait = null;
    if (lassoPoints) {
      if (lassoPoints.length > 2) {
        etape();
        mc.globalCompositeOperation = operation();
        mc.fillStyle = '#fff';
        mc.beginPath(); lassoPoints.forEach(([x, y], i) => (i ? mc.lineTo(x, y) : mc.moveTo(x, y))); mc.closePath(); mc.fill();
        mc.globalCompositeOperation = 'source-over';
      }
      lassoPoints = null; debutForme = null;
      dessiner();
    }
  };
  scene.addEventListener('pointerup', fin);
  scene.addEventListener('pointercancel', fin);
  scene.addEventListener('pointerleave', () => { curseurPinceau.hidden = true; });
  scene.addEventListener('contextmenu', (e) => e.preventDefault());

  function baguette([x, y]) {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= L || yi >= H) return;
    pixels ??= pc.getImageData(0, 0, L, H);
    const zone = zoneMagique(pixels, L, H, xi, yi, tolerance);
    const img = new ImageData(L, H);
    for (let i = 0; i < zone.length; i++) if (zone[i]) img.data[i * 4 + 3] = 255, img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    const calque = new OffscreenCanvas(L, H);
    const kc = calque.getContext('2d');
    kc.putImageData(img, 0, 0);
    etape();
    mc.globalCompositeOperation = operation();
    mc.filter = 'blur(0.6px)';     // bord un peu adouci
    mc.drawImage(calque, 0, 0);
    mc.filter = 'none';
    mc.globalCompositeOperation = 'source-over';
    dessiner();
  }

  /* Recalcule le détourage automatique (repart de zéro, annulable dans l'éditeur). */
  async function auto(bt) {
    bt.disabled = true; const lib = bt.lastChild.textContent; bt.lastChild.textContent = 'Calcul…';
    try {
      const m = await createImageBitmap(await detourer(enreg.image));
      etape();
      mc.globalCompositeOperation = 'copy'; mc.drawImage(m, 0, 0, L, H); mc.globalCompositeOperation = 'source-over';
      m.close(); dessiner();
    } catch (e) { console.error(e); toast(`Détourage impossible : ${e.message}`); }
    bt.disabled = false; bt.lastChild.textContent = lib;
  }

  /* ----- Clavier : annuler / rétablir de l'éditeur, pas de l'appli ----- */
  const clavier = (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const t = e.key.toLowerCase();
    if (t === 'z' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); annulerEtape(); }
    else if (t === 'y' || (t === 'z' && e.shiftKey)) { e.preventDefault(); e.stopImmediatePropagation(); retablirEtape(); }
  };
  addEventListener('keydown', clavier, true);

  async function fermer(valider) {
    if (!valider && modifie && !confirm('Abandonner les modifications du détourage ?')) return;
    if (valider) {
      if (!modifie && avaitMasque) { fermerVraiment(); return; }
      // Bord très légèrement adouci pour un rendu propre
      const final = new OffscreenCanvas(L, H);
      const fc = final.getContext('2d');
      fc.filter = 'blur(0.7px)'; fc.drawImage(masque, 0, 0); fc.filter = 'none';
      const blob = await final.convertToBlob({ type: 'image/png' });
      await enregistrerMasque(objetId, photoId, blob);
      toast('Détourage enregistré', { libelle: 'Annuler', fn: () => historique.annuler() });
    }
    fermerVraiment();
  }
  function fermerVraiment() {
    removeEventListener('keydown', clavier, true);
    dialogue.close();
    dialogue.remove();
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); fermer(false); });

  document.body.append(dialogue);
  dialogue.showModal();
  majBarre();
  requestAnimationFrame(() => { cadrer(); dessiner(); });
  addEventListener('resize', cadrer);
  dialogue.addEventListener('close', () => removeEventListener('resize', cadrer));
  if (!avaitMasque) toast('Pas encore de détourage : entoure l’objet avec le lasso « Garder ».');
  return dialogue;
}

/* Objet détouré en PNG transparent (taille d'origine, retouches comprises, recadré au plus près). */
export async function pngTransparent(objet, photoId) {
  const { rendre } = await import('../photos/rendu.js');
  const r = { ...reglagesDe(objet, photoId), detoure: true, fond: 'transparent', ombre: 0, marge: 0, cadre: 'objet', badge: '', dimL: '', dimH: '', loupe: null, loupes: [], filigrane: '' };
  const c = await rendre(photoId, r, { tailleMax: 2560 });
  return c.convertToBlob({ type: 'image/png' });
}
