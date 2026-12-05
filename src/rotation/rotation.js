/* Rotation 360° et présentation animée, exportables en vidéo (WebM / MP4) ou GIF.
   Deux modes :
   - « Tour des photos » : les photos prises autour de l'objet s'enchaînent en fondu (vraie rotation),
     on peut aussi tourner l'objet en glissant le doigt ;
   - « Plateau 3D » : à partir d'UNE photo détourée, l'objet pivote doucement sur un plateau,
     avec perspective et ombre (effet 2,5D, sans montrer de face cachée). */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import { rendre, reglagesDe } from '../photos/rendu.js';
import { idCouverture } from '../photos/photos.js';
import { creerGif } from '../export/gif.js';
import { telecharger, nomFichier } from '../export/export.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';

const TAILLE = 720;
const SANS_HABILLAGE = { badge: '', filigrane: '', loupe: null, loupes: [], dimL: '', dimH: '' };

/* Formats vidéo possibles, du préféré au moins bon (MP4 n'existe que sur les navigateurs récents). */
export function formatVideo() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const [type, ext] of [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']]) {
    if (MediaRecorder.isTypeSupported(type)) return { type, ext };
  }
  return null;
}

/* ---------- Mode « Tour des photos » ---------- */
async function imagesTour(objet) {
  const res = [];
  for (const pid of objet.photos) {
    const r = { ...reglagesDe(objet, pid), ...SANS_HABILLAGE, cadre: '1:1' };
    res.push(await rendre(pid, r, { tailleMax: TAILLE }));
  }
  return res;
}
function dessinerTour(ctx, images, phase) {
  // phase dans [0, 1[ : position sur le tour ; fondu entre deux photos voisines
  const n = images.length;
  const p = ((phase % 1) + 1) % 1 * n;
  const i = Math.floor(p), f = p - i;
  const a = images[i], b = images[(i + 1) % n];
  ctx.globalAlpha = 1; ctx.drawImage(a, 0, 0, TAILLE, TAILLE);
  const fondu = Math.max(0, (f - 0.6) / 0.4);       // l'image reste nette puis fond vers la suivante
  if (fondu > 0) { ctx.globalAlpha = fondu; ctx.drawImage(b, 0, 0, TAILLE, TAILLE); ctx.globalAlpha = 1; }
}

/* ---------- Mode « Plateau 3D » ---------- */
async function imagePlateau(objet, photoId) {
  const reglages = reglagesDe(objet, photoId);
  const objetSeul = await rendre(photoId, { ...reglages, ...SANS_HABILLAGE, fond: 'transparent', ombre: 0, marge: 0.16, cadre: '1:1' }, { tailleMax: TAILLE });
  if (reglages.detoure) return { image: objetSeul, fond: reglages.fond, detoure: true };
  // Photo non détourée : on la présente comme un tableau, réduite, sur un fond clair
  const c = new OffscreenCanvas(TAILLE, TAILLE);
  const k = 0.68 * TAILLE / Math.max(objetSeul.width, objetSeul.height);
  const l = objetSeul.width * k, hh = objetSeul.height * k;
  c.getContext('2d').drawImage(objetSeul, (TAILLE - l) / 2, (TAILLE - hh) / 2, l, hh);
  return { image: c, fond: '#f4f1ec', detoure: false };
}
function dessinerPlateau(ctx, { image, fond, detoure }, phase, amplitude = 0.55) {
  const angle = Math.sin(phase * Math.PI * 2) * amplitude;   // radians, aller-retour
  const W = TAILLE, c = Math.cos(angle), s = Math.sin(angle);
  ctx.fillStyle = fond; ctx.fillRect(0, 0, W, W);
  // plateau : ellipse douce, ombre qui suit l'objet
  ctx.save();
  ctx.translate(W / 2, W * 0.84); ctx.scale(1, 0.16);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, W * 0.36);
  g.addColorStop(0, 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, W * 0.36, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // l'objet, découpé en bandes verticales : chaque bande est placée et agrandie selon sa profondeur
  const bandes = 90, lb = image.width / bandes;
  const k = W / image.width;
  for (let j = 0; j < bandes; j++) {
    const u = (j + 0.5) / bandes - 0.5;                       // -0.5 … 0.5
    const z = u * s;                                          // profondeur
    const persp = 1 / (1 + z * 0.5);
    const x0 = W / 2 + (u - 0.5 / bandes) * W * c * persp;
    const x1 = W / 2 + (u + 0.5 / bandes) * W * c * persp;
    const hb = image.height * k * persp;
    const yb = W * (detoure ? 0.5 : 0.5) - hb / 2 + (1 - persp) * W * 0.12;
    const ombre = 1 - Math.max(0, z) * 0.35;                  // le côté qui s'éloigne s'assombrit un peu
    ctx.globalAlpha = 1;
    ctx.drawImage(image, j * lb, 0, lb + 0.6, image.height, Math.min(x0, x1), yb, Math.abs(x1 - x0) + 0.8, hb);
    if (ombre < 1) {
      ctx.fillStyle = `rgba(0,0,0,${(1 - ombre) * 0.5})`;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillRect(Math.min(x0, x1), yb, Math.abs(x1 - x0) + 0.8, hb);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

/* ---------- Fenêtre ---------- */
export async function ouvrirRotation(objetId, photoId) {
  const objet = depot.obtenirObjet(objetId);
  if (!objet?.photos.length) { toast('Ajoute d’abord des photos.'); return; }
  const vue = h('canvas', { class: 'rotation-vue', width: TAILLE, height: TAILLE });
  const ctx = vue.getContext('2d');
  const etat = h('p', { class: 'muet petit', role: 'status' }, 'Préparation…');
  let mode = objet.photos.length >= 4 ? 'tour' : 'plateau';
  let images = null, plateau = null;
  let phase = 0, vitesse = 1, enLecture = true, dernier = performance.now(), raf = 0;

  const segMode = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Mode' },
    h('button', { type: 'button', role: 'radio', 'data-m': 'tour', onclick: () => choisirMode('tour') }, 'Tour des photos'),
    h('button', { type: 'button', role: 'radio', 'data-m': 'plateau', onclick: () => choisirMode('plateau') }, 'Plateau 3D'));
  const btLecture = h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Pause', onclick: () => { enLecture = !enLecture; majLecture(); } });
  const reglVitesse = h('input', { type: 'range', min: 0.3, max: 2.5, step: 0.1, value: 1, 'aria-label': 'Vitesse', oninput: (e) => { vitesse = Number(e.target.value); } });
  const fmt = formatVideo();
  const btVideo = h('button', { class: 'btn principal', type: 'button', disabled: !fmt, onclick: () => exporterVideo() },
    h('span', { html: icone('telecharger', 18) }), `Vidéo ${fmt ? fmt.ext.toUpperCase() : '(indisponible)'}`);
  const btGif = h('button', { class: 'btn', type: 'button', onclick: () => exporterGif() }, h('span', { html: icone('telecharger', 18) }), 'GIF animé');
  const aide = h('p', { class: 'muet petit' });

  const dialogue = h('dialog', { class: 'dialogue large rotation', 'aria-labelledby': 'titre-rotation' },
    h('header', { class: 'dialogue-tete' }, h('h2', { id: 'titre-rotation' }, 'Rotation 360°'),
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Fermer', html: icone('fermer'), onclick: () => dialogue.close() })),
    h('section', {}, segMode, aide, h('div', { class: 'rotation-scene' }, vue),
      h('div', { class: 'rangee rotation-commandes' }, btLecture, h('label', { class: 'curseur' }, h('span', { class: 'etiquette' }, 'Vitesse'), reglVitesse)),
      etat,
      h('div', { class: 'rangee' }, btVideo, btGif)));

  function majLecture() { btLecture.innerHTML = icone(enLecture ? 'pause' : 'lecture'); btLecture.setAttribute('aria-label', enLecture ? 'Pause' : 'Lecture'); }
  function dessiner() {
    if (mode === 'tour' && images) dessinerTour(ctx, images, phase);
    else if (mode === 'plateau' && plateau) dessinerPlateau(ctx, plateau, phase);
  }
  const duree = () => (mode === 'tour' ? Math.max(2, images ? images.length * 0.6 : 3) : 4);   // secondes par tour
  function boucle(t) {
    const dt = (t - dernier) / 1000; dernier = t;
    if (enLecture && !glisse) phase = (phase + (dt * vitesse) / duree()) % 1;
    dessiner();
    raf = requestAnimationFrame(boucle);
  }

  async function choisirMode(m) {
    mode = m;
    segMode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.m === m)));
    aide.textContent = m === 'tour'
      ? 'Prends 8 à 24 photos en tournant autour de l’objet (même distance, même hauteur), dans l’ordre. Glisse pour le faire tourner.'
      : 'L’objet pivote doucement sur un plateau. Idéal avec une photo détourée.';
    etat.textContent = 'Préparation…';
    try {
      if (m === 'tour' && !images) images = await imagesTour(objet);
      if (m === 'plateau' && !plateau) plateau = await imagePlateau(objet, photoId || idCouverture(objet) || objet.photos[0]);
      etat.textContent = m === 'tour' ? `${images.length} photo${images.length > 1 ? 's' : ''}` : (plateau.detoure ? '' : 'Astuce : enlève le fond de la photo pour un vrai effet plateau.');
      if (m === 'tour' && images.length < 4) etat.textContent += ' : ajoute des photos pour une rotation plus fluide.';
    } catch (e) { console.error(e); etat.textContent = 'Préparation impossible.'; }
  }

  /* Glisser pour tourner */
  let glisse = null;
  vue.addEventListener('pointerdown', (e) => { vue.setPointerCapture(e.pointerId); glisse = { x: e.clientX, phase }; });
  vue.addEventListener('pointermove', (e) => { if (glisse) phase = (glisse.phase - (e.clientX - glisse.x) / vue.getBoundingClientRect().width + 10) % 1; });
  const lacher = () => { glisse = null; };
  vue.addEventListener('pointerup', lacher); vue.addEventListener('pointercancel', lacher);

  /* Images d'un tour complet, pour l'export. */
  function imagesExport(fps, taille) {
    const n = Math.round(duree() / vitesse * fps);
    const c = new OffscreenCanvas(TAILLE, TAILLE), cx = c.getContext('2d');
    const r = new OffscreenCanvas(taille, taille), rx = r.getContext('2d', { willReadFrequently: true });
    const res = [];
    for (let i = 0; i < n; i++) {
      if (mode === 'tour') dessinerTour(cx, images, i / n); else dessinerPlateau(cx, plateau, i / n);
      rx.drawImage(c, 0, 0, taille, taille);
      res.push(rx.getImageData(0, 0, taille, taille));
    }
    return res;
  }

  async function exporterGif() {
    btGif.disabled = true; etat.textContent = 'Création du GIF…';
    await new Promise((r) => setTimeout(r, 30));
    try {
      const imgs = imagesExport(15, 480);
      const gif = creerGif(imgs, 7);
      await telecharger(gif, `${nomFichier(objet.titre)}-360.gif`);
      etat.textContent = `GIF prêt (${(gif.size / 1048576).toFixed(1).replace('.', ',')} Mo)`;
    } catch (e) { console.error(e); etat.textContent = 'GIF impossible.'; }
    btGif.disabled = false;
  }

  /* Vidéo : on rejoue un tour complet en temps réel dans un canvas enregistré. */
  async function exporterVideo() {
    btVideo.disabled = true; etat.textContent = 'Enregistrement de la vidéo…';
    const c = h('canvas', { width: 1080, height: 1080 });
    const cx = c.getContext('2d');
    const tmp = new OffscreenCanvas(TAILLE, TAILLE), tx = tmp.getContext('2d');
    const flux = c.captureStream(30);
    const morceaux = [];
    const enr = new MediaRecorder(flux, { mimeType: fmt.type, videoBitsPerSecond: 6_000_000 });
    enr.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
    const fini = new Promise((r) => { enr.onstop = r; });
    const tours = mode === 'plateau' ? 2 : 1;
    const total = duree() / vitesse * tours * 1000;
    enr.start();
    const debut = performance.now();
    await new Promise((resolu) => {
      const etape = () => {
        const t = performance.now() - debut;
        const ph = Math.min(t / total, 1) * tours;
        if (mode === 'tour') dessinerTour(tx, images, ph); else dessinerPlateau(tx, plateau, ph);
        cx.drawImage(tmp, 0, 0, 1080, 1080);
        if (t >= total) resolu(); else requestAnimationFrame(etape);
      };
      etape();
    });
    enr.stop();
    await fini;
    const blob = new Blob(morceaux, { type: fmt.type.split(';')[0] });
    await telecharger(blob, `${nomFichier(objet.titre)}-360.${fmt.ext}`);
    etat.textContent = `Vidéo prête (${(blob.size / 1048576).toFixed(1).replace('.', ',')} Mo)`;
    btVideo.disabled = false;
  }

  dialogue.addEventListener('close', () => { cancelAnimationFrame(raf); dialogue.remove(); });
  dialogue.addEventListener('click', (e) => { if (e.target === dialogue) dialogue.close(); });
  document.body.append(dialogue);
  dialogue.showModal();
  majLecture();
  await choisirMode(mode);
  raf = requestAnimationFrame(boucle);
  return dialogue;
}
