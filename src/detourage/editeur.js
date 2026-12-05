/* Détourage à la main, en plein écran, façon Photoshop.
   Deux couches séparées :
   - le DÉTOURAGE (ce qui est gardé ; les zones enlevées sont teintées en rouge),
   - la SÉLECTION (entourée de pointillés qui défilent), qu'on construit en plusieurs fois :
     Nouvelle / Ajouter (Maj) / Soustraire (Alt) / Intersection (Maj+Alt).
   Outils de sélection : rectangle, ellipse, lasso, lasso polygonal, baguette magique, pinceau de sélection,
   sélection d'objet (on encadre un objet, l'IA trouve ses contours).
   Puis on applique la sélection au détourage : garder uniquement, enlever, ajouter, limiter.
   Pinceau « Garder » et gomme avec taille et dureté (limités à la sélection s'il y en a une).
   Deux doigts, la molette, l'outil main ou la barre d'espace pour zoomer et se déplacer. */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import { oublierMasque, reglagesDe, transformer } from '../photos/rendu.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { detourer } from './moteur.js';

const TAILLE_TRAVAIL = 2048;   // plus grand côté du masque modifié
const MAX_ETAPES = 20;

/* Enregistre un nouveau masque (annulable) et force le nouveau rendu de la photo. */
export async function enregistrerMasque(objetId, photoId, nouveau, libelle = 'Détourage à la main', enPlus = {}) {
  const ancien = (await depot.lirePhoto(photoId))?.masque || null;
  const reglagesAvant = depot.obtenirObjet(objetId)?.reglagesPhotos || {};
  const poser = async (masque, reglages) => {
    await depot.majPhoto(photoId, { masque });
    oublierMasque(photoId);
    await depot.majObjet(objetId, { reglagesPhotos: reglages });
  };
  const apres = { ...reglagesAvant, [photoId]: { ...(reglagesAvant[photoId] || {}), ...enPlus, detoure: true, masqueV: Date.now() } };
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

/* Sélection par couleur proche : d'un seul tenant (remplissage par lignes) ou dans toute l'image. */
function zoneMagique(donnees, l, hh, x0, y0, tolerance, contigue = true) {
  const d = donnees.data;
  const res = new Uint8Array(l * hh);
  const i0 = (y0 * l + x0) * 4;
  const r0 = d[i0], g0 = d[i0 + 1], b0 = d[i0 + 2];
  const seuil = (tolerance * 4.4) ** 2;     // tolérance 0–100 → distance de couleur
  const proche = (p) => { const i = p * 4; const dr = d[i] - r0, dg = d[i + 1] - g0, db = d[i + 2] - b0; return dr * dr + dg * dg + db * db <= seuil; };
  if (!contigue) { for (let p = 0; p < l * hh; p++) if (proche(p)) res[p] = 1; return res; }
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

const OUTILS = [
  ['rect', 'Rectangle', 'rect', 'Glisse pour tracer un rectangle de sélection.'],
  ['ellipse', 'Ellipse', 'ellipse', 'Glisse pour tracer une ellipse de sélection.'],
  ['lasso', 'Lasso', 'lasso', 'Entoure la zone à sélectionner, puis lâche.'],
  ['polygone', 'Polygonal', 'polygone', 'Touche point par point. Reviens sur le premier point, double-clique ou Entrée pour fermer. Échap pour abandonner.'],
  ['baguette', 'Baguette', 'baguette', 'Touche une couleur : toute la zone de couleur proche est sélectionnée.'],
  ['objet', 'Objet', 'cible', 'Encadre un objet : il est trouvé tout seul et sélectionné (quelques secondes).'],
  ['selpinceau', 'Pinceau sél.', 'selpinceau', 'Peins la sélection à la main.'],
  ['pinceau', 'Garder', 'pinceau', 'Peins directement ce que tu veux garder (seulement dans la sélection s’il y en a une).'],
  ['gomme', 'Gomme', 'gomme', 'Efface directement ce que tu veux enlever (seulement dans la sélection s’il y en a une).'],
  ['main', 'Main', 'main', 'Glisse pour te déplacer. Molette ou deux doigts pour zoomer.'],
];
const OUTILS_SELECTION = ['rect', 'ellipse', 'lasso', 'polygone', 'baguette', 'objet', 'selpinceau'];
const MODES = [['nouvelle', 'Nouvelle'], ['ajouter', 'Ajouter'], ['soustraire', 'Soustraire'], ['intersection', 'Intersection']];
const COMPO_MODE = { nouvelle: 'copy', ajouter: 'source-over', soustraire: 'destination-out', intersection: 'destination-in' };

export async function ouvrirEditeur(objetId, photoId) {
  const enreg = await depot.lirePhoto(photoId);
  if (!enreg) return;
  const source = await createImageBitmap(enreg.image);
  const k = Math.min(1, TAILLE_TRAVAIL / Math.max(source.width, source.height));
  const L = Math.round(source.width * k), H = Math.round(source.height * k);
  const toile = () => new OffscreenCanvas(L, H);

  const photo = toile();
  const pc = photo.getContext('2d', { willReadFrequently: true });
  pc.drawImage(source, 0, 0, L, H);
  source.close();
  let pixels = null;   // lu à la première utilisation de la baguette

  const masque = toile();
  const mc = masque.getContext('2d');
  const avaitMasque = !!enreg.masque;
  if (avaitMasque) {
    const m = await createImageBitmap(enreg.masque);
    mc.drawImage(m, 0, 0, L, H);
    m.close();
  }
  const selection = toile();
  const sc = selection.getContext('2d', { willReadFrequently: true });
  let selActive = false;
  let boiteSel = null;               // { x, y, l, h } de la sélection
  const bord = toile();              // contour de la sélection (pour les pointillés)
  const bc = bord.getContext('2d');
  const compo = toile();
  const cc = compo.getContext('2d');
  const fourmis = toile();
  // Photo recadrée ou tournée : on montre la zone visible (le détourage, lui, couvre toute la photo)
  const rPhoto = reglagesDe(depot.obtenirObjet(objetId), photoId);
  const tournee = !!(rPhoto.rot90 || rPhoto.redresser || rPhoto.miroirH || rPhoto.miroirV);
  const zoneVisible = rPhoto.recadre && !tournee ? rPhoto.recadre : null;
  const fc = fourmis.getContext('2d');

  /* ----- Interface ----- */
  const vue = h('canvas', { class: 'editeur-vue', width: L, height: H });
  const vc = vue.getContext('2d');
  const damier = motifDamier(vc);
  const curseurPinceau = h('div', { class: 'editeur-pinceau', hidden: true });
  const attente = h('div', { class: 'editeur-attente', hidden: true }, h('span', { class: 'rond-attente' }), h('span', { class: 'texte' }, 'Recherche de l’objet…'));
  const scene = h('div', { class: 'editeur-scene' }, vue, curseurPinceau, attente);
  const aide = h('p', { class: 'editeur-aide' });

  let outil = 'objet';
  let modeSel = 'nouvelle';
  let apercu = 'rouge';
  const opt = { taille: 40, durete: 80, tolerance: 20, contigue: true, egaux: false, pixels: 10 };
  let modifie = false;

  const bouton = (lib, ico, fn, titre) => h('button', { class: 'btn petit', type: 'button', title: titre || lib, onclick: fn }, ico ? h('span', { html: icone(ico, 16) }) : null, lib);
  const barreOutils = h('nav', { class: 'editeur-barre', 'aria-label': 'Outils' },
    ...OUTILS.map(([k2, lib, ico]) => h('button', { type: 'button', 'data-v': k2, title: lib, 'aria-label': lib, onclick: () => { outil = k2; polyAbandon(); majBarre(); } },
      h('span', { html: icone(ico, 20) }), h('small', {}, lib))));
  const segMode = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Mode de sélection' },
    ...MODES.map(([k2, lib]) => h('button', { type: 'button', role: 'radio', 'data-mode': k2, onclick: () => { modeSel = k2; majBarre(); } }, lib)));
  const reglette = (cle, lib, min, max, pas, aff) => {
    const sortie = h('output');
    const entree = h('input', { type: 'range', min, max, step: pas, value: opt[cle], 'aria-label': lib, oninput: (e) => { opt[cle] = Number(e.target.value); sortie.textContent = aff(opt[cle]); } });
    sortie.textContent = aff(opt[cle]);
    const el = h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, lib, sortie), entree);
    el.dataset.cle = cle;
    return el;
  };
  const rTaille = reglette('taille', 'Taille', 4, 200, 1, (v) => `${v} px`);
  const rDurete = reglette('durete', 'Dureté', 0, 100, 1, (v) => `${v} %`);
  const rTolerance = reglette('tolerance', 'Tolérance', 1, 80, 1, (v) => v);
  const caseContigue = h('label', { class: 'case' }, h('input', { type: 'checkbox', checked: true, onchange: (e) => { opt.contigue = e.target.checked; } }), 'D’un seul tenant');
  const caseEgaux = h('label', { class: 'case' }, h('input', { type: 'checkbox', onchange: (e) => { opt.egaux = e.target.checked; } }), 'Carré / rond parfait');
  const options = h('div', { class: 'editeur-options' }, segMode, rTaille, rDurete, rTolerance, caseContigue, caseEgaux);

  const champPx = h('input', { class: 'champ mini', type: 'number', min: 1, max: 200, value: opt.pixels, 'aria-label': 'Pixels', oninput: (e) => { opt.pixels = Math.max(1, Number(e.target.value) || 1); } });
  const actionsSel = h('div', { class: 'editeur-groupe groupe-sel' },
    h('span', { class: 'titre-groupe' }, 'Sélection'),
    bouton('Garder uniquement la sélection', 'recadrer', () => appliquer('garder-seul'), 'Tout ce qui est hors de la sélection est enlevé'),
    bouton('Enlever', 'gomme', () => appliquer('enlever'), 'Enlève ce qui est sélectionné'),
    bouton('Ajouter au détourage', 'plus', () => appliquer('ajouter'), 'Garde aussi ce qui est sélectionné'),
    bouton('Limiter à la sélection', null, () => appliquer('limiter'), 'Garde le détourage actuel, mais seulement dans la sélection'),
    h('span', { class: 'sep' }),
    bouton('Inverser', 'inverser', () => inverser(), 'Ctrl+Maj+I'),
    bouton('Désélectionner', null, () => deselectionner(), 'Ctrl+D'),
    h('span', { class: 'sep' }),
    bouton('Agrandir', null, () => modifierSel('agrandir')), bouton('Réduire', null, () => modifierSel('reduire')),
    bouton('Contour progressif', null, () => modifierSel('progressif')), bouton('Lisser', null, () => modifierSel('lisser')),
    h('label', { class: 'case' }, champPx, 'px'));
  const actionsGen = h('div', { class: 'editeur-groupe' },
    h('span', { class: 'titre-groupe' }, 'Sélectionner'),
    bouton('Tout', null, () => toutSelectionner(), 'Ctrl+A'),
    bouton('Le sujet', 'cible', (e) => objetDans(null, e.currentTarget), 'Trouve l’objet principal de la photo'),
    bouton('Ce qui est gardé', null, () => chargerDetourage(), 'Sélectionne le détourage actuel'),
    h('span', { class: 'sep' }),
    h('span', { class: 'titre-groupe' }, 'Détourage'),
    bouton('Auto', 'baguette', (e) => auto(e.currentTarget)),
    bouton('Tout garder', null, () => { etape(); mc.globalCompositeOperation = 'source-over'; mc.fillStyle = '#fff'; mc.fillRect(0, 0, L, H); dessiner(); }),
    bouton('Tout enlever', null, () => { etape(); mc.clearRect(0, 0, L, H); dessiner(); }),
    h('span', { class: 'sep' }),
    h('span', { class: 'titre-groupe' }, 'Aperçu'),
    h('div', { class: 'segments compacts seg-apercu', role: 'radiogroup', 'aria-label': 'Aperçu' },
      ...[['rouge', 'Rouge'], ['damier', 'Damier'], ['noir', 'Noir'], ['blanc', 'Blanc'], ['original', 'Original']].map(([k2, lib]) =>
        h('button', { type: 'button', role: 'radio', 'data-apercu': k2, onclick: () => { apercu = k2; majBarre(); dessiner(); } }, lib))),
    bouton('Voir tout', null, () => cadrer()));

  const btAnnuler = h('button', { class: 'btn-ico', type: 'button', title: 'Annuler (Ctrl+Z)', 'aria-label': 'Annuler', html: icone('annuler'), onclick: () => annulerEtape() });
  const btRetablir = h('button', { class: 'btn-ico', type: 'button', title: 'Rétablir (Ctrl+Y)', 'aria-label': 'Rétablir', html: icone('retablir'), onclick: () => retablirEtape() });

  const dialogue = h('dialog', { class: 'editeur editeur-ps', 'aria-label': 'Détourage à la main' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Détourage à la main'),
      h('div', { class: 'rangee' }, btAnnuler, btRetablir,
        h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider'))),
    h('div', { class: 'editeur-corps' }, barreOutils, scene),
    h('footer', { class: 'editeur-outils' }, options, actionsSel, actionsGen, aide));

  function majBarre() {
    barreOutils.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === outil)));
    segMode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === modeSel)));
    dialogue.querySelectorAll('[data-apercu]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.apercu === apercu)));
    const estSel = OUTILS_SELECTION.includes(outil);
    segMode.hidden = !estSel;
    rTaille.hidden = !['selpinceau', 'pinceau', 'gomme'].includes(outil);
    rDurete.hidden = !['selpinceau', 'pinceau', 'gomme'].includes(outil);
    rTolerance.hidden = caseContigue.hidden = outil !== 'baguette';
    caseEgaux.hidden = !['rect', 'ellipse'].includes(outil);
    actionsSel.classList.toggle('inactif', !selActive);
    actionsSel.querySelectorAll('button').forEach((b) => { b.disabled = !selActive; });
    aide.textContent = (rPhoto.recadre ? 'Photo recadrée (cadre blanc) : si tu gardes des choses en dehors, le recadrage sera retiré. ' : '')
      + OUTILS.find((o) => o[0] === outil)[3]
      + (estSel ? ' Maj = ajouter, Alt = soustraire.' : '')
      + (selActive ? ' Puis choisis quoi faire de la sélection.' : '');
    btAnnuler.disabled = !pileAnnuler.length;
    btRetablir.disabled = !pileRetablir.length;
    vue.style.cursor = outil === 'main' || espace ? 'grab' : ['pinceau', 'gomme', 'selpinceau'].includes(outil) ? 'none' : 'crosshair';
  }

  /* ----- Contour de la sélection (pointillés qui défilent) ----- */
  function majBord() {
    const d = sc.getImageData(0, 0, L, H).data;
    const img = new ImageData(L, H), e = img.data;
    let x0 = L, y0 = H, x1 = -1, y1 = -1;
    const dedans = (i) => d[i * 4 + 3] >= 128;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < L; x++) {
        const i = y * L + x;
        if (!dedans(i)) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x === 0 || y === 0 || x === L - 1 || y === H - 1 || !dedans(i - 1) || !dedans(i + 1) || !dedans(i - L) || !dedans(i + L)) e[i * 4 + 3] = 255;
      }
    }
    selActive = x1 >= 0;
    boiteSel = selActive ? { x: x0, y: y0, l: x1 - x0 + 1, h: y1 - y0 + 1 } : null;
    bc.clearRect(0, 0, L, H);
    bc.putImageData(img, 0, 0);
    versionBord++;
    majBarre();
  }
  let decalFourmis = 0, versionBord = 0;
  const bordEpais = { c: toile(), ep: 0, v: -1 };
  function dessinerFourmis() {
    const s = echelleEcran();
    const ep = Math.max(1, Math.round(1.2 / s));          // contour visible quel que soit le zoom
    const pas = Math.max(2, Math.round(5 / s));
    fc.globalCompositeOperation = 'copy';
    fc.fillStyle = '#000'; fc.fillRect(0, 0, L, H);
    fc.globalCompositeOperation = 'source-over';
    fc.strokeStyle = '#fff'; fc.lineWidth = pas;
    fc.beginPath();
    for (let t = -H - pas * 4 + (decalFourmis % (pas * 2)); t < L + pas * 2; t += pas * 2) { fc.moveTo(t, 0); fc.lineTo(t + H, H); }
    fc.stroke();
    // contour épaissi selon le zoom (recalculé seulement si besoin)
    if (bordEpais.ep !== ep || bordEpais.v !== versionBord) {
      const x = bordEpais.c.getContext('2d');
      x.clearRect(0, 0, L, H);
      for (let dx = 0; dx < ep; dx++) for (let dy = 0; dy < ep; dy++) x.drawImage(bord, dx - (ep >> 1), dy - (ep >> 1));
      bordEpais.ep = ep; bordEpais.v = versionBord;
    }
    fc.globalCompositeOperation = 'destination-in';
    fc.drawImage(bordEpais.c, 0, 0);
    fc.globalCompositeOperation = 'source-over';
    vc.drawImage(fourmis, 0, 0);
  }
  const minuterie = setInterval(() => { if (selActive && dialogue.open) { decalFourmis += Math.max(1, 2 / echelleEcran()); dessiner(); } }, 200);

  /* ----- Affichage ----- */
  let trace = null;            // forme en cours : liste de points
  let rafPrevu = false;
  function dessiner() {
    if (rafPrevu) return;
    rafPrevu = true;
    requestAnimationFrame(() => {
      rafPrevu = false;
      if (trait) recomposerTrait();
      vc.globalAlpha = 1;
      if (apercu === 'original') vc.drawImage(photo, 0, 0);
      else {
        vc.fillStyle = apercu === 'noir' ? '#000' : apercu === 'blanc' ? '#fff' : damier;
        vc.fillRect(0, 0, L, H);
        if (apercu === 'rouge') {
          // zones enlevées : photo pâle teintée de rouge (comme le « masque rapide » de Photoshop)
          vc.globalAlpha = 0.45; vc.drawImage(photo, 0, 0);
          vc.globalAlpha = 1; vc.fillStyle = 'rgba(220,38,38,.28)'; vc.fillRect(0, 0, L, H);
        }
        cc.globalCompositeOperation = 'copy'; cc.drawImage(masque, 0, 0);
        cc.globalCompositeOperation = 'source-in'; cc.drawImage(photo, 0, 0);
        vc.drawImage(compo, 0, 0);
      }
      if (zoneVisible) {
        const { x, y, l, h: hh } = zoneVisible, s = echelleEcran();
        vc.save();
        vc.fillStyle = 'rgba(0,0,0,.35)';
        vc.beginPath(); vc.rect(0, 0, L, H); vc.rect(x * L, y * H, l * L, hh * H); vc.fill('evenodd');
        vc.strokeStyle = '#fff'; vc.lineWidth = 2 / s; vc.setLineDash([10 / s, 6 / s]);
        vc.strokeRect(x * L, y * H, l * L, hh * H);
        vc.restore();
      }
      if (selActive) dessinerFourmis();
      if (trace?.length > 1) {
        const s = echelleEcran();
        vc.save();
        vc.lineWidth = 1.5 / s; vc.setLineDash([6 / s, 4 / s]);
        vc.strokeStyle = modeSel === 'soustraire' ? '#dc2626' : '#2563eb';
        vc.fillStyle = modeSel === 'soustraire' ? 'rgba(220,38,38,.12)' : 'rgba(37,99,235,.12)';
        vc.beginPath(); trace.forEach(([x, y], i) => (i ? vc.lineTo(x, y) : vc.moveTo(x, y)));
        if (outil === 'polygone' && polySuivant) vc.lineTo(...polySuivant); else vc.closePath();
        vc.fill(); vc.stroke();
        if (outil === 'polygone') { vc.setLineDash([]); vc.fillStyle = '#fff'; vc.beginPath(); vc.arc(trace[0][0], trace[0][1], 5 / s, 0, Math.PI * 2); vc.fill(); vc.stroke(); }
        vc.restore();
      }
    });
  }

  /* ----- Étapes (annuler / rétablir dans l'éditeur) : détourage + sélection ----- */
  const pileAnnuler = [], pileRetablir = [];
  const cliche = () => { const m = toile(), s = toile(); m.getContext('2d').drawImage(masque, 0, 0); s.getContext('2d').drawImage(selection, 0, 0); return { m, s }; };
  const poser = (ctx, c) => { ctx.globalCompositeOperation = 'copy'; ctx.drawImage(c, 0, 0); ctx.globalCompositeOperation = 'source-over'; };
  const remettre = ({ m, s }) => { poser(mc, m); poser(sc, s); majBord(); };
  function etape() {
    pileAnnuler.push(cliche());
    if (pileAnnuler.length > MAX_ETAPES) pileAnnuler.shift();
    pileRetablir.length = 0;
    modifie = true;
    majBarre();
  }
  function annulerEtape() { if (!pileAnnuler.length) return; polyAbandon(); pileRetablir.push(cliche()); remettre(pileAnnuler.pop()); dessiner(); }
  function retablirEtape() { if (!pileRetablir.length) return; pileAnnuler.push(cliche()); remettre(pileRetablir.pop()); dessiner(); }

  /* ----- Sélection ----- */
  // Applique une forme (canvas blanc+alpha) à la sélection selon le mode choisi (ou Maj / Alt).
  function combiner(calque, mode = modeSel) {
    etape();
    sc.globalCompositeOperation = COMPO_MODE[mode];
    sc.drawImage(calque, 0, 0);
    sc.globalCompositeOperation = 'source-over';
    majBord(); dessiner();
  }
  function calqueForme(points) {
    const c = toile(), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.beginPath(); points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.fill();
    return c;
  }
  function forme(type, [x0, y0], [x1, y1]) {
    let l = x1 - x0, hh = y1 - y0;
    if (opt.egaux || maj) { const c = Math.max(Math.abs(l), Math.abs(hh)); l = Math.sign(l || 1) * c; hh = Math.sign(hh || 1) * c; }
    if (type !== 'ellipse') return [[x0, y0], [x0 + l, y0], [x0 + l, y0 + hh], [x0, y0 + hh]];
    const cx = x0 + l / 2, cy = y0 + hh / 2, pts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push([cx + Math.cos(a) * l / 2, cy + Math.sin(a) * hh / 2]); }
    return pts;
  }
  function toutSelectionner() { const c = toile(), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, L, H); combiner(c, 'nouvelle'); }
  function deselectionner() { if (!selActive) return; etape(); sc.clearRect(0, 0, L, H); majBord(); dessiner(); }
  function inverser() {
    etape();
    sc.globalCompositeOperation = 'xor'; sc.fillStyle = '#fff'; sc.fillRect(0, 0, L, H); sc.globalCompositeOperation = 'source-over';
    majBord(); dessiner();
  }
  function chargerDetourage() { combiner(masque, 'nouvelle'); }

  /* Agrandir / réduire / contour progressif / lisser : flou puis seuil. */
  function modifierSel(quoi) {
    if (!selActive) return;
    const r = opt.pixels;
    etape();
    const t = toile(), x = t.getContext('2d', { willReadFrequently: true });
    x.filter = `blur(${r / 2}px)`; x.drawImage(selection, 0, 0); x.filter = 'none';
    if (quoi !== 'progressif') {
      const img = x.getImageData(0, 0, L, H), d = img.data;
      const seuil = quoi === 'agrandir' ? 10 : quoi === 'reduire' ? 245 : 128;
      for (let i = 3; i < d.length; i += 4) { d[i] = d[i] > seuil ? 255 : 0; d[i - 1] = d[i - 2] = d[i - 3] = 255; }
      x.putImageData(img, 0, 0);
    }
    poser(sc, t);
    majBord(); dessiner();
  }

  /* Applique la sélection au détourage. */
  function appliquer(quoi) {
    if (!selActive) return;
    etape();
    if (quoi === 'garder-seul') poser(mc, selection);
    else {
      mc.globalCompositeOperation = { enlever: 'destination-out', ajouter: 'source-over', limiter: 'destination-in' }[quoi];
      mc.drawImage(selection, 0, 0);
      mc.globalCompositeOperation = 'source-over';
    }
    dessiner();
  }

  /* Sélection d'objet : l'IA de détourage cherche l'objet dans le cadre (ou dans toute la photo). */
  let rechercheEnCours = false;
  async function objetDans(cadre, bt, mode = modeSel) {
    if (rechercheEnCours) return;
    rechercheEnCours = true; attente.hidden = false; if (bt) bt.disabled = true;
    try {
      let { x, y, l, h: hh } = cadre || { x: 0, y: 0, l: L, h: H };
      // un peu de marge autour du cadre : l'objet est mieux reconnu avec son contexte
      const m = Math.round(Math.max(l, hh) * 0.06);
      x = Math.max(0, Math.floor(x - m)); y = Math.max(0, Math.floor(y - m));
      l = Math.min(L - x, Math.ceil(l + 2 * m)); hh = Math.min(H - y, Math.ceil(hh + 2 * m));
      if (l < 8 || hh < 8) return;
      const morceau = new OffscreenCanvas(l, hh);
      morceau.getContext('2d').drawImage(photo, x, y, l, hh, 0, 0, l, hh);
      const resultat = await createImageBitmap(await detourer(await morceau.convertToBlob({ type: 'image/png' })));
      const c = toile(), cx = c.getContext('2d');
      cx.drawImage(resultat, x, y, l, hh);
      resultat.close();
      if (cadre) {
        // on ne garde que ce qui est dans le cadre tracé
        cx.globalCompositeOperation = 'destination-in';
        cx.fillRect(cadre.x, cadre.y, cadre.l, cadre.h);
      }
      combiner(c, mode);
    } catch (e) { console.error(e); toast(`Recherche impossible : ${e.message}`); }
    finally { rechercheEnCours = false; attente.hidden = true; if (bt) bt.disabled = false; }
  }

  /* ----- Zoom et déplacement ----- */
  const vueT = { s: 1, x: 0, y: 0 };
  const appliquerVue = () => { vue.style.transform = `translate(${vueT.x}px, ${vueT.y}px) scale(${vueT.s})`; };
  const echelleEcran = () => vue.getBoundingClientRect().width / L || 1;
  function cadrer() {
    const r = scene.getBoundingClientRect();
    const s = Math.min(r.width / L, r.height / H) * 0.96;
    vueT.s = s; vueT.x = (r.width - L * s) / 2; vueT.y = (r.height - H * s) / 2;
    appliquerVue(); dessiner();
  }
  function zoomer(facteur, cx, cy) {
    const r = scene.getBoundingClientRect();
    const px = cx - r.left, py = cy - r.top;
    const s2 = Math.min(Math.max(vueT.s * facteur, 0.05), 30);
    vueT.x = px - (px - vueT.x) * (s2 / vueT.s);
    vueT.y = py - (py - vueT.y) * (s2 / vueT.s);
    vueT.s = s2;
    appliquerVue();
  }
  scene.addEventListener('wheel', (e) => { e.preventDefault(); zoomer(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });

  /* ----- Pinceaux (détourage ou sélection) : trait accumulé, appliqué en direct ----- */
  let trait = null;            // { cible, calque, base, dernier, op }
  function tampon(ctx, [x, y], r) {
    const dur = opt.durete / 100;
    if (dur >= 0.99) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); return; }
    const g = ctx.createRadialGradient(x, y, r * dur, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  function peindre(de, a) {
    const r = opt.taille / 2 / echelleEcran();
    const x = trait.calque.getContext('2d');
    const d = Math.hypot(a[0] - de[0], a[1] - de[1]), pas = Math.max(1, r * 0.25), n = Math.max(1, Math.ceil(d / pas));
    x.globalCompositeOperation = 'lighten';
    for (let i = 1; i <= n; i++) tampon(x, [de[0] + (a[0] - de[0]) * (i / n), de[1] + (a[1] - de[1]) * (i / n)], r);
  }
  function commencerTrait(p, versSelection) {
    etape();
    const calque = toile();
    const op = versSelection ? (modeSel === 'soustraire' || alt ? 'destination-out' : 'source-over') : outil === 'gomme' ? 'destination-out' : 'source-over';
    trait = { cible: versSelection ? sc : mc, base: pileAnnuler.at(-1)[versSelection ? 's' : 'm'], calque, dernier: p, op, limiter: !versSelection && selActive };
    if (versSelection && modeSel === 'nouvelle' && !maj && !alt) sc.clearRect(0, 0, L, H);
    if (versSelection && modeSel === 'nouvelle' && !maj && !alt) trait.base = toile();
    peindre(p, p); dessiner();
  }
  // cible = base ⊕ (trait ∩ sélection)
  let effectif = null;
  function recomposerTrait() {
    let c = trait.calque;
    if (trait.limiter) {
      effectif ??= toile();
      const e = effectif.getContext('2d');
      e.globalCompositeOperation = 'copy'; e.drawImage(trait.calque, 0, 0);
      e.globalCompositeOperation = 'destination-in'; e.drawImage(selection, 0, 0);
      e.globalCompositeOperation = 'source-over';
      c = effectif;
    }
    poser(trait.cible, trait.base);
    trait.cible.globalCompositeOperation = trait.op; trait.cible.drawImage(c, 0, 0); trait.cible.globalCompositeOperation = 'source-over';
  }
  function finirTrait() {
    if (!trait) return;
    recomposerTrait();
    const versSel = trait.cible === sc;
    trait = null;
    if (versSel) majBord();
    dessiner();
  }
  function majCurseur(e) {
    if (!['pinceau', 'gomme', 'selpinceau'].includes(outil) || e.pointerType === 'touch' || espace) { curseurPinceau.hidden = true; return; }
    const r = scene.getBoundingClientRect();
    curseurPinceau.hidden = false;
    Object.assign(curseurPinceau.style, { width: `${opt.taille}px`, height: `${opt.taille}px`, left: `${e.clientX - r.left}px`, top: `${e.clientY - r.top}px` });
    curseurPinceau.dataset.mode = outil === 'gomme' ? 'enlever' : outil === 'selpinceau' ? 'selection' : 'garder';
  }

  /* ----- Lasso polygonal ----- */
  let polySuivant = null;
  function polyAbandon() { if (outil !== 'polygone' && trace && polyEnCours) { trace = null; polyEnCours = false; dessiner(); } }
  let polyEnCours = false;
  function polyFermer() {
    if (trace?.length > 2) combiner(calqueForme(trace), modeCourant());
    trace = null; polyEnCours = false; polySuivant = null; dessiner();
  }

  /* ----- Gestes ----- */
  const pointeurs = new Map();
  let pincement = null, glisse = null, debut = null, modeGeste = null;
  let maj = false, alt = false, espace = false;
  const modeCourant = () => modeGeste || modeSel;
  const versImage = (e) => {
    const r = vue.getBoundingClientRect();
    return [(e.clientX - r.left) * (L / r.width), (e.clientY - r.top) * (H / r.height)];
  };

  scene.addEventListener('pointerdown', (e) => {
    if (rechercheEnCours) return;
    scene.setPointerCapture(e.pointerId);
    pointeurs.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointeurs.size === 2) {
      // deux doigts : on abandonne le geste en cours et on passe en zoom / déplacement
      if (trait) { trait = null; annulerEtape(); pileRetablir.pop(); }
      if (!polyEnCours) trace = null;
      debut = null; dessiner();
      const [a, b] = [...pointeurs.values()];
      pincement = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
      return;
    }
    if (pointeurs.size > 2 || e.button === 2) return;
    if (outil === 'main' || espace || e.button === 1) { glisse = { x: e.clientX, y: e.clientY }; vue.style.cursor = 'grabbing'; return; }
    modeGeste = e.shiftKey && e.altKey ? 'intersection' : e.shiftKey ? 'ajouter' : e.altKey ? 'soustraire' : null;
    const p = versImage(e);
    if (outil === 'pinceau' || outil === 'gomme') commencerTrait(p, false);
    else if (outil === 'selpinceau') commencerTrait(p, true);
    else if (outil === 'lasso') trace = [p];
    else if (outil === 'rect' || outil === 'ellipse' || outil === 'objet') { debut = p; trace = forme(outil === 'ellipse' ? 'ellipse' : 'rect', p, p); }
    else if (outil === 'baguette') baguette(p);
    else if (outil === 'polygone') {
      const s = echelleEcran();
      if (polyEnCours && trace.length > 2 && Math.hypot(p[0] - trace[0][0], p[1] - trace[0][1]) < 12 / s) { polyFermer(); return; }
      if (!polyEnCours) { trace = [p]; polyEnCours = true; } else trace.push(p);
      dessiner();
    }
  });
  scene.addEventListener('pointermove', (e) => {
    majCurseur(e);
    if (outil === 'polygone' && polyEnCours && !pointeurs.size) { polySuivant = versImage(e); dessiner(); }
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
    if (glisse) { vueT.x += e.clientX - glisse.x; vueT.y += e.clientY - glisse.y; glisse = { x: e.clientX, y: e.clientY }; appliquerVue(); return; }
    const p = versImage(e);
    if (trait) { peindre(trait.dernier, p); trait.dernier = p; dessiner(); }
    else if (debut) { trace = forme(outil === 'ellipse' ? 'ellipse' : 'rect', debut, p); dessiner(); }
    else if (trace && outil === 'lasso') { trace.push(p); dessiner(); }
  });
  const fin = (e) => {
    pointeurs.delete(e.pointerId);
    if (pincement) { if (pointeurs.size < 2) pincement = null; return; }
    if (glisse) { glisse = null; majBarre(); return; }
    if (trait) finirTrait();
    if (debut) {
      const pts = trace; debut = null; trace = null;
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      const cadre = { x: Math.min(...xs), y: Math.min(...ys), l: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      const s = echelleEcran();
      if (cadre.l * s < 4 || cadre.h * s < 4) {
        // simple clic : désélectionne (comme Photoshop)
        if (modeCourant() === 'nouvelle') deselectionner();
      } else if (outil === 'objet') objetDans(cadre, null, modeCourant());
      else combiner(calqueForme(pts), modeCourant());
      dessiner();
    } else if (trace && outil === 'lasso') {
      if (trace.length > 2) combiner(calqueForme(trace), modeCourant());
      trace = null; dessiner();
    }
    if (outil !== 'polygone') modeGeste = null;
  };
  scene.addEventListener('pointerup', fin);
  scene.addEventListener('pointercancel', fin);
  scene.addEventListener('pointerleave', () => { curseurPinceau.hidden = true; });
  scene.addEventListener('dblclick', () => { if (outil === 'polygone' && polyEnCours) { trace.pop(); polyFermer(); } });
  scene.addEventListener('contextmenu', (e) => e.preventDefault());

  function baguette([x, y]) {
    const xi = Math.floor(x), yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= L || yi >= H) return;
    pixels ??= pc.getImageData(0, 0, L, H);
    const zone = zoneMagique(pixels, L, H, xi, yi, opt.tolerance, opt.contigue);
    const img = new ImageData(L, H);
    for (let i = 0; i < zone.length; i++) if (zone[i]) img.data[i * 4 + 3] = 255, img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255;
    const calque = toile();
    calque.getContext('2d').putImageData(img, 0, 0);
    combiner(calque, modeCourant());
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

  /* ----- Clavier : raccourcis de l'éditeur (pas ceux de l'appli) ----- */
  const clavier = (e) => {
    maj = e.shiftKey; alt = e.altKey;
    if (e.target.closest?.('input[type=number]')) return;
    const t = e.key.toLowerCase();
    if (e.type === 'keyup') { if (e.key === ' ') { espace = false; majBarre(); } return; }
    if (e.key === ' ' && !espace) { espace = true; majBarre(); e.preventDefault(); return; }
    if (e.key === 'Escape' && polyEnCours) { e.preventDefault(); e.stopImmediatePropagation(); trace = null; polyEnCours = false; dessiner(); return; }
    if (e.key === 'Enter' && polyEnCours) { e.preventDefault(); polyFermer(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (selActive) { e.preventDefault(); appliquer('enlever'); } return; }
    if (!(e.ctrlKey || e.metaKey)) {
      const raccourci = { m: 'rect', l: 'lasso', w: 'baguette', b: 'pinceau', e: 'gomme', h: 'main', o: 'objet' }[t];
      if (raccourci && !e.altKey) { outil = raccourci; majBarre(); }
      return;
    }
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (t === 'z' && !e.shiftKey) { stop(); annulerEtape(); }
    else if (t === 'y' || (t === 'z' && e.shiftKey)) { stop(); retablirEtape(); }
    else if (t === 'd') { stop(); deselectionner(); }
    else if (t === 'a') { stop(); toutSelectionner(); }
    else if (t === 'i' && e.shiftKey) { stop(); inverser(); }
    else if (t === '0') { stop(); cadrer(); }
  };
  addEventListener('keydown', clavier, true);
  addEventListener('keyup', clavier, true);

  async function fermer(valider) {
    if (!valider && modifie && !confirm('Abandonner les modifications du détourage ?')) return;
    if (valider) {
      if (!modifie && avaitMasque && !(rPhoto.recadre && depasse(masque))) { fermerVraiment(); return; }
      // bord très légèrement adouci pour un rendu propre
      const final = toile();
      const fc2 = final.getContext('2d');
      fc2.filter = 'blur(0.6px)'; fc2.drawImage(masque, 0, 0); fc2.filter = 'none';
      const blob = await final.convertToBlob({ type: 'image/png' });
      const enPlus = {};
      if (rPhoto.recadre && depasse(final)) enPlus.recadre = null;
      await enregistrerMasque(objetId, photoId, blob, 'Détourage à la main', enPlus);
      toast(enPlus.recadre === null ? 'Détourage enregistré. Recadrage retiré pour tout montrer.' : 'Détourage enregistré', { libelle: 'Annuler', fn: () => historique.annuler() });
    }
    fermerVraiment();
  }
  /* Ce qui est gardé dépasse-t-il de la zone recadrée ? (calculé après rotation éventuelle) */
  function depasse(m) {
    const t = transformer(m, rPhoto, { avecRecadre: false, largeur: L, hauteur: H });
    const l = t.width, hh = t.height;
    const d = t.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, l, hh).data;
    const { x, y, l: cl, h: ch } = rPhoto.recadre;
    const x0 = Math.floor(x * l) - 2, x1 = Math.ceil((x + cl) * l) + 2, y0 = Math.floor(y * hh) - 2, y1 = Math.ceil((y + ch) * hh) + 2;
    for (let j = 0; j < hh; j++) for (let i = 0; i < l; i++) {
      if ((i < x0 || i > x1 || j < y0 || j > y1) && d[(j * l + i) * 4 + 3] > 64) return true;
    }
    return false;
  }
  function fermerVraiment() {
    removeEventListener('keydown', clavier, true);
    removeEventListener('keyup', clavier, true);
    clearInterval(minuterie);
    dialogue.close();
    dialogue.remove();
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); if (polyEnCours) { trace = null; polyEnCours = false; dessiner(); return; } fermer(false); });

  document.body.append(dialogue);
  dialogue.showModal();
  majBarre();
  requestAnimationFrame(() => { cadrer(); dessiner(); });
  addEventListener('resize', cadrer);
  dialogue.addEventListener('close', () => removeEventListener('resize', cadrer));
  if (!avaitMasque) toast('Pas encore de détourage : encadre l’objet avec l’outil « Objet », puis « Garder uniquement la sélection ».');
  return dialogue;
}

/* Objet détouré en PNG transparent (taille d'origine, retouches comprises, recadré au plus près). */
export async function pngTransparent(objet, photoId) {
  const { rendre } = await import('../photos/rendu.js');
  const r = { ...reglagesDe(objet, photoId), detoure: true, fond: 'transparent', ombre: 0, marge: 0, cadre: 'objet', badge: '', dimL: '', dimH: '', loupe: null, loupes: [], filigrane: '' };
  const c = await rendre(photoId, r, { tailleMax: 2560 });
  return c.convertToBlob({ type: 'image/png' });
}
