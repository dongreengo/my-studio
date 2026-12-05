/* Rendu d'une photo à partir de l'original et de ses réglages (non destructif).
   L'original n'est jamais modifié : on « rejoue » la recette à chaque affichage ou export.
   Recette (réglages) d'une photo, rangée dans objet.reglagesPhotos[idPhoto] : voir REGLAGES_DEFAUT. */
import * as depot from '../noyau/depot.js';
import { habiller } from './habillage.js';
import { decouperObjets, calquesParDefaut, compositionValide, dessinerCalque, boiteCalque, ombreCalque } from './calques.js';
import { lireEclairage, aEclairage, eclairerFond, derriereObjets, surObjets, eclairerPhoto } from './eclairage.js';

export const REGLAGES_DEFAUT = Object.freeze({
  detoure: false,                       // fond enlevé ?
  fond: '#ffffff',                      // couleur du fond (si détourée)
  ombre: 0.35,                          // 0 = aucune, 1 = forte
  marge: 0.1,                           // espace autour de l'objet détouré (part du côté)
  cadre: 'original',                    // 'original', '1:1', '4:3', '3:4', '4:5', '9:16', '16:9'
  zoom: 1, decalX: 0, decalY: 0,        // recadrage d'une photo non détourée
  lum: 0, contraste: 0, saturation: 0, temperature: 0, nettete: 0, // -100..100 (netteté 0..100)
  ombres: 0, hautesLumieres: 0, vibrance: 0, vignette: 0,          // -100..100
  // Recadrage libre (outil « Recadrer ») : rotation par quarts de tour, redressement fin, miroirs,
  // puis zone gardée { x, y, l, h } (entre 0 et 1) dans l'image tournée
  rot90: 0, redresser: 0, miroirH: false, miroirV: false, recadre: null,
  // Recadrage de la photo retouchée (fond, éclairage, composition compris), même forme :
  // { rot90, redresser, miroirH, miroirV, recadre } ou null
  final: null,
  // Mise en valeur (voir habillage.js)
  badge: '', badgePos: 'hg', badgeCouleur: '#D9481C',
  dimL: '', dimH: '',                   // cotes affichées, ex. « 40 cm »
  loupe: null,                          // ancienne loupe unique { x, y, z } (reprise dans « loupes »)
  loupes: [],                           // loupes sur les défauts (voir habillage.js)
  filigrane: '', filigraneOpacite: 0.6,
  // Éclairage (voir eclairage.js) et objets séparés placés à la main (voir calques.js)
  eclairage: null,
  calques: null, calquesV: 0,
});

export const CADRES = {
  original: { libelle: 'Original' },
  '1:1': { libelle: 'Carré 1:1', ratio: 1 },
  '4:3': { libelle: 'Paysage 4:3 (Leboncoin)', ratio: 4 / 3 },
  '3:4': { libelle: 'Portrait 3:4 (Vinted)', ratio: 3 / 4 },
  '4:5': { libelle: 'Portrait 4:5 (réseaux)', ratio: 4 / 5 },
  '9:16': { libelle: 'Story 9:16', ratio: 9 / 16 },
  '16:9': { libelle: 'Large 16:9', ratio: 16 / 9 },
};

export const COULEURS_FOND = ['#ffffff', '#f4f1ec', '#e9eef3', '#e8e8e8', '#1c1a1b', '#f7e3d6', '#dfeee2', '#e6e1f2'];

export function reglagesDe(objet, photoId) {
  return { ...REGLAGES_DEFAUT, ...(objet?.reglagesPhotos?.[photoId] || {}) };
}

/* ---------- Images décodées, gardées un moment en mémoire ---------- */
const bitmaps = new Map(); // clé → Promise<ImageBitmap>
function bitmap(cle, blobAsync) {
  if (!bitmaps.has(cle)) {
    bitmaps.set(cle, blobAsync().then((b) => (b ? createImageBitmap(b) : null)));
    if (bitmaps.size > 24) bitmaps.delete(bitmaps.keys().next().value);
  }
  return bitmaps.get(cle);
}
export function oublierMasque(photoId) { bitmaps.delete(`${photoId}:masque`); }

/* ---------- Outils ---------- */
const nouveauCanvas = (l, h) => new OffscreenCanvas(Math.max(1, Math.round(l)), Math.max(1, Math.round(h)));

/* Filtre CSS pour lumière / contraste / saturation (rapide, fait par la carte graphique). */
function filtreCss(r) {
  const parts = [];
  if (r.lum) parts.push(`brightness(${1 + r.lum / 200})`);
  if (r.contraste) parts.push(`contrast(${1 + r.contraste / 150})`);
  if (r.saturation) parts.push(`saturate(${1 + r.saturation / 100})`);
  return parts.join(' ') || 'none';
}

/* Température (chaud/froid) et netteté : calcul pixel par pixel. */
function retouchesPixels(canvas, r) {
  if (r.vignette) vignetter(canvas, r.vignette);
  if (!r.temperature && !r.nettete && !r.ombres && !r.hautesLumieres && !r.vibrance) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width: l, height: h } = canvas;
  const img = ctx.getImageData(0, 0, l, h);
  const d = img.data;
  if (r.ombres || r.hautesLumieres || r.vibrance) {
    const so = (r.ombres || 0) * 0.6, sh = (r.hautesLumieres || 0) * 0.6, v = (r.vibrance || 0) / 100;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      // ombres : éclaircit (ou fonce) surtout les zones sombres ; hautes lumières : surtout les zones claires
      const delta = so * (1 - lum) ** 2 + sh * lum ** 2;
      if (delta) { d[i] += delta; d[i + 1] += delta; d[i + 2] += delta; }
      if (v) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        const k = 1 + v * (1 - (mx - mn) / 255);          // les couleurs ternes gagnent plus
        const m = (d[i] + d[i + 1] + d[i + 2]) / 3;
        d[i] = m + (d[i] - m) * k; d[i + 1] = m + (d[i + 1] - m) * k; d[i + 2] = m + (d[i + 2] - m) * k;
      }
    }
  }
  if (r.temperature) {
    const t = r.temperature * 0.35;
    for (let i = 0; i < d.length; i += 4) { d[i] += t; d[i + 2] -= t; d[i + 1] += t * 0.1; }
  }
  if (r.nettete > 0) {
    // Masque flou (unsharp mask) 3×3 : on accentue la différence avec la moyenne des voisins.
    const k = r.nettete / 60;
    const src = new Uint8ClampedArray(d);
    const ligne = l * 4;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < l - 1; x++) {
        const i = y * ligne + x * 4;
        if (src[i + 3] === 0) continue;
        for (let c = 0; c < 3; c++) {
          const j = i + c;
          const moy = (src[j - 4] + src[j + 4] + src[j - ligne] + src[j + ligne]) / 4;
          d[j] = src[j] + k * (src[j] - moy);
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

/* Vignette : bords assombris (valeur positive) ou éclaircis (négative). */
function vignetter(canvas, v) {
  const ctx = canvas.getContext('2d');
  const { width: l, height: h } = canvas;
  const g = ctx.createRadialGradient(l / 2, h / 2, Math.min(l, h) * 0.3, l / 2, h / 2, Math.hypot(l, h) / 2);
  const c = v > 0 ? '0,0,0' : '255,255,255';
  g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(1, `rgba(${c},${Math.abs(v) / 100 * 0.7})`);
  ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.fillStyle = g; ctx.fillRect(0, 0, l, h); ctx.restore();
}

/* ---------- Recadrage libre : rotation, redressement, miroirs, zone gardée ---------- */
export const aTransformation = (r) => !!(r.rot90 || r.redresser || r.miroirH || r.miroirV || r.recadre);

/* Géométrie d'une transformation : taille de l'image tournée et matrice (source → image tournée). */
function geometrie(r, largeur, hauteur) {
  const quart = ((r.rot90 || 0) % 4 + 4) % 4;
  const W = quart % 2 ? hauteur : largeur, H = quart % 2 ? largeur : hauteur;
  const t = ((r.redresser || 0) * Math.PI) / 180;
  // agrandissement pour que l'image redressée remplisse le cadre (pas de coins vides)
  const c = Math.abs(Math.cos(t)), si = Math.abs(Math.sin(t));
  const k = Math.max((W * c + H * si) / W, (W * si + H * c) / H);
  const m = new DOMMatrix()
    .translate(W / 2, H / 2).rotate((r.redresser || 0))
    .scale(k * (r.miroirH ? -1 : 1), k * (r.miroirV ? -1 : 1))
    .rotate(quart * 90).translate(-largeur / 2, -hauteur / 2);
  return { W, H, m };
}

/* Applique la même transformation à la photo et à son masque (le masque est étiré à la taille de la photo). */
export function transformer(source, r, { avecRecadre = true, largeur = source.width, hauteur = source.height } = {}) {
  const { W, H, m } = geometrie(r, largeur, hauteur);
  const tourne = nouveauCanvas(W, H);
  const ctx = tourne.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(m);
  ctx.drawImage(source, 0, 0, largeur, hauteur);
  if (!avecRecadre || !r.recadre) return tourne;
  const { x, y, l, h } = r.recadre;
  const out = nouveauCanvas(l * W, h * H);
  out.getContext('2d').drawImage(tourne, x * W, y * H, l * W, h * H, 0, 0, out.width, out.height);
  return out;
}

/* Recadrage de la photo retouchée : l'image rendue est tournée puis coupée ;
   la zone des objets (pour les cotes) suit le même chemin. */
const aFinal = (r) => !!(r.final && aTransformation(r.final));
function transformerFinal(canvas, f) {
  const { W, H, m } = geometrie(f, canvas.width, canvas.height);
  const out = transformer(canvas, f);
  const b = canvas.boite;
  if (b) {
    const pts = [[b.x, b.y], [b.x + b.l, b.y], [b.x, b.y + b.h], [b.x + b.l, b.y + b.h]].map(([x, y]) => m.transformPoint(new DOMPoint(x, y)));
    const z = f.recadre || { x: 0, y: 0, l: 1, h: 1 };
    const kx = out.width / (z.l * W), ky = out.height / (z.h * H);
    const xs = pts.map((p) => Math.max(0, Math.min(out.width, (p.x - z.x * W) * kx)));
    const ys = pts.map((p) => Math.max(0, Math.min(out.height, (p.y - z.y * H) * ky)));
    out.boite = { x: Math.min(...xs), y: Math.min(...ys), l: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
  }
  return out;
}

/* Photo retouchée, sans habillage ni recadrage final : pour l'outil « Recadrer » (mode photo retouchée). */
export async function apercuRetouche(photoId, reglages, tailleMax = 1400) {
  return rendre(photoId, { ...reglages, final: null, badge: '', dimL: '', dimH: '', loupe: null, loupes: [], filigrane: '' }, { tailleMax });
}

/* Photo tournée (sans la zone gardée) : pour l'outil « Recadrer ». */
export async function apercuTransforme(photoId, r, tailleMax = 1600) {
  const source = await bitmap(`${photoId}:image`, async () => (await depot.lirePhoto(photoId))?.image);
  const k = Math.min(1, tailleMax / Math.max(source.width, source.height));
  return transformer(source, r, { avecRecadre: false, largeur: Math.round(source.width * k), hauteur: Math.round(source.height * k) });
}

/* Boîte englobante de l'objet dans le masque (pixels assez opaques). */
function boiteMasque(canvasMasque) {
  const { width: l, height: h } = canvasMasque;
  const d = canvasMasque.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, l, h).data;
  let x0 = l, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < l; x++) {
      if (d[(y * l + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  return x1 < 0 ? { x: 0, y: 0, l, h } : { x: x0, y: y0, l: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/* ---------- Rendu principal ---------- */

/* Renvoie un OffscreenCanvas avec la photo finale. tailleMax = plus grand côté voulu. */
export async function rendre(photoId, reglages, { tailleMax = 1600 } = {}) {
  const r = { ...REGLAGES_DEFAUT, ...reglages };
  let source = await bitmap(`${photoId}:image`, async () => (await depot.lirePhoto(photoId))?.image);
  if (!source) throw new Error('Photo introuvable');
  // recadrage de la photo retouchée : on rend plus grand pour garder la finesse après la coupe
  const f = aFinal(r) ? r.final : null;
  const zoomF = f?.recadre ? Math.min(2.5, 1 / Math.max(f.recadre.l, f.recadre.h)) : 1;
  const taille = Math.round(tailleMax * zoomF);
  let masque = r.detoure ? await bitmap(`${photoId}:masque`, async () => (await depot.lirePhoto(photoId))?.masque) : null;
  if (aTransformation(r)) {
    const kT = Math.min(1, (taille * 1.6) / Math.max(source.width, source.height));   // pas besoin de plus
    const dims = { largeur: Math.round(source.width * kT), hauteur: Math.round(source.height * kT) };
    if (masque) masque = transformer(masque, r, dims);
    source = transformer(source, r, dims);
  }
  let canvas = masque ? rendreDetouree(source, masque, r, taille, photoId) : rendreSimple(source, r, taille);
  if (f) {
    canvas = transformerFinal(canvas, f);
    const k = tailleMax / Math.max(canvas.width, canvas.height);
    if (k < 1) {
      const petit = nouveauCanvas(canvas.width * k, canvas.height * k);
      const pc = petit.getContext('2d'); pc.imageSmoothingQuality = 'high';
      pc.drawImage(canvas, 0, 0, petit.width, petit.height);
      const b = canvas.boite;
      if (b) petit.boite = { x: b.x * k, y: b.y * k, l: b.l * k, h: b.h * k };
      canvas = petit;
    }
  }
  return habiller(canvas, r, canvas.boite);
}

/* Photo non détourée : recadrage au format choisi (zoom + décalage), puis retouches. */
function rendreSimple(source, r, tailleMax) {
  const ratioSrc = source.width / source.height;
  const ratio = CADRES[r.cadre]?.ratio || ratioSrc;
  // Plus grande zone au bon format dans la photo, réduite par le zoom
  let cl = source.width, ch = source.height;
  if (ratio > ratioSrc) ch = cl / ratio; else cl = ch * ratio;
  cl /= r.zoom; ch /= r.zoom;
  const cx = (source.width - cl) / 2 * (1 + r.decalX);
  const cy = (source.height - ch) / 2 * (1 + r.decalY);
  const k = Math.min(1, tailleMax / Math.max(cl, ch));
  const canvas = nouveauCanvas(cl * k, ch * k);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.filter = filtreCss(r);
  ctx.drawImage(source, cx, cy, cl, ch, 0, 0, canvas.width, canvas.height);
  ctx.filter = 'none';
  retouchesPixels(canvas, r);
  eclairerPhoto(canvas, lireEclairage(r));
  return canvas;
}

/* Clé de cache des objets séparés : même photo, même masque, même transformation, même taille. */
const cleObjets = (photoId, r, lt, ht) => `${photoId}|${r.masqueV ?? 0}|${r.rot90}|${r.redresser}|${r.miroirH}|${r.miroirV}|${JSON.stringify(r.recadre)}|${lt}x${ht}`;

/* Découpe de l'objet à la taille de travail, retouches comprises. */
function decouper(source, masque, r, tailleMax) {
  const kSrc = Math.min(1, (tailleMax * 1.2) / Math.max(source.width, source.height));
  const lt = Math.round(source.width * kSrc), ht = Math.round(source.height * kSrc);
  const decoupe = nouveauCanvas(lt, ht);
  const dc = decoupe.getContext('2d', { willReadFrequently: true });
  dc.imageSmoothingQuality = 'high';
  dc.drawImage(masque, 0, 0, lt, ht);            // masque étiré à la taille de la photo
  dc.globalCompositeOperation = 'source-in';
  dc.filter = filtreCss(r);
  dc.drawImage(source, 0, 0, lt, ht);
  dc.filter = 'none';
  dc.globalCompositeOperation = 'source-over';
  retouchesPixels(decoupe, r);
  return decoupe;
}

/* Taille du cadre final : format choisi, ou carré par défaut (le plus polyvalent). */
function tailleCadre(r, tailleMax, ratioObjet) {
  const ratio = r.cadre === 'objet' ? ratioObjet : CADRES[r.cadre]?.ratio || 1;
  return { L: ratio >= 1 ? tailleMax : tailleMax * ratio, H: ratio >= 1 ? tailleMax / ratio : tailleMax };
}

/* Photo détourée : objet découpé, recentré et mis à l'échelle sur le fond, avec une ombre au sol.
   Avec une composition (objets placés à la main), chaque objet est dessiné à sa place. Puis l'éclairage. */
function rendreDetouree(source, masque, r, tailleMax, photoId) {
  const decoupe = decouper(source, masque, r, tailleMax);
  const b = boiteMasque(decoupe);
  let objets = null;
  if (Array.isArray(r.calques) && r.calques.length) {
    objets = decouperObjets(decoupe, cleObjets(photoId, r, decoupe.width, decoupe.height));
    if (!compositionValide(r, objets.length)) objets = null;
  }
  const e = lireEclairage(r);
  const { L, H } = tailleCadre(r, tailleMax, b.l / b.h);
  const canvas = nouveauCanvas(L, H);
  const W = canvas.width, Hc = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = r.fond;
  ctx.fillRect(0, 0, W, Hc);
  if (r.fond !== 'transparent' && aEclairage(e)) eclairerFond(ctx, W, Hc, e);

  // Les objets sur un calque à part (pour l'éclairage), les ombres directement sur le fond
  const calque = nouveauCanvas(W, Hc);
  const cc = calque.getContext('2d');
  cc.imageSmoothingQuality = 'high';
  const boites = [];
  if (objets) {
    for (const c of r.calques) {
      const o = objets[c.i];
      if (!o || c.cache) continue;
      const bc = boiteCalque(o, c, W, Hc);
      bc.dessiner = (x) => dessinerCalque(x, o, c, W, Hc);
      boites.push(bc);
      ombreCalque(ctx, bc, r.ombre);
      dessinerCalque(cc, o, c, W, Hc);
    }
  } else {
    // Mise à l'échelle automatique : l'objet occupe tout l'espace moins la marge, centré, un peu bas
    const libreL = W * (1 - 2 * r.marge), libreH = Hc * (1 - 2 * r.marge);
    const k = Math.min(libreL / b.l, libreH / b.h);
    const ol = b.l * k, oh = b.h * k;
    const ox = (W - ol) / 2;
    const oy = (Hc - oh) / 2 + Hc * r.marge * 0.25;
    boites.push({ x: ox, y: oy, l: ol, h: oh, dessiner: (x) => x.drawImage(decoupe, b.x, b.y, b.l, b.h, ox, oy, ol, oh) });
    ombreCalque(ctx, boites[0], r.ombre);
    cc.drawImage(decoupe, b.x, b.y, b.l, b.h, ox, oy, ol, oh);
  }
  if (aEclairage(e)) {
    derriereObjets(ctx, calque, W, Hc, e, boites);
    surObjets(calque, W, Hc, e);
  }
  ctx.drawImage(calque, 0, 0);
  // zone de tous les objets, pour les cotes
  const x0 = Math.min(...boites.map((q) => q.x)), y0 = Math.min(...boites.map((q) => q.y));
  const x1 = Math.max(...boites.map((q) => q.x + q.l)), y1 = Math.max(...boites.map((q) => q.y + q.h));
  canvas.boite = boites.length ? { x: x0, y: y0, l: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, l: W, h: Hc };
  if (!boites.length) canvas.boite = { x: 0, y: 0, l: W, h: Hc };
  return canvas;
}

/* Pour l'écran « Composer » : objets séparés (retouches comprises), taille du cadre et placement actuel. */
export async function preparerComposition(photoId, reglages, tailleMax = 1200) {
  const r = { ...REGLAGES_DEFAUT, ...reglages };
  let source = await bitmap(`${photoId}:image`, async () => (await depot.lirePhoto(photoId))?.image);
  let masque = await bitmap(`${photoId}:masque`, async () => (await depot.lirePhoto(photoId))?.masque);
  if (!source || !masque) return null;
  if (aTransformation(r)) {
    const kT = Math.min(1, (tailleMax * 1.6) / Math.max(source.width, source.height));
    const dims = { largeur: Math.round(source.width * kT), hauteur: Math.round(source.height * kT) };
    masque = transformer(masque, r, dims);
    source = transformer(source, r, dims);
  }
  const decoupe = decouper(source, masque, r, tailleMax);
  const b = boiteMasque(decoupe);
  const objets = decouperObjets(decoupe, cleObjets(photoId, r, decoupe.width, decoupe.height));
  const { L, H } = tailleCadre({ ...r, cadre: r.cadre === 'objet' ? '1:1' : r.cadre }, tailleMax, 1);
  const W = Math.round(L), Hc = Math.round(H);
  const defaut = calquesParDefaut(objets, b, W, Hc, r.marge);
  const calques = compositionValide(r, objets.length) ? r.calques.map((c) => ({ ...c })) : defaut;
  // les objets ajoutés depuis (absents de la composition) sont remis à leur place d'origine
  for (const d of defaut) if (!calques.some((c) => c.i === d.i)) calques.push(d);
  return { objets, W, H: Hc, calques, defaut, decoupe, r };
}

/* ---------- Réglage automatique ---------- */

/* Mesure la photo et propose lumière / contraste / saturation pour un rendu « propre ». */
export async function reglagesAuto(photoId, reglages) {
  const r = { ...REGLAGES_DEFAUT, ...reglages, lum: 0, contraste: 0, saturation: 0, temperature: 0, nettete: 0, ombres: 0, hautesLumieres: 0, vibrance: 0, vignette: 0 };
  const canvas = await rendre(photoId, { ...r, detoure: false, cadre: 'original' }, { tailleMax: 256 });
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
  const lums = []; let sr = 0, sb = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    sr += d[i]; sb += d[i + 2]; n++;
  }
  lums.sort((a, b) => a - b);
  const p = (q) => lums[Math.floor(q * (lums.length - 1))];
  const med = p(0.5), etendue = p(0.97) - p(0.03);
  const borner = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
  return {
    ...reglages,
    lum: borner((140 - med) * 0.5, -40, 50),
    contraste: borner((200 - etendue) * 0.25, -10, 40),
    saturation: 12,
    temperature: borner(((sb - sr) / n) * 0.4, -30, 30),   // corrige une dominante bleue ou orange
    nettete: 25,
  };
}

/* ---------- Adresses d'aperçu (en mémoire) ---------- */
const apercus = new Map(); // clé → Promise<string>
export function urlRendu(photoId, reglages, tailleMax) {
  const cle = `${photoId}|${tailleMax}|${JSON.stringify(reglages)}`;
  if (!apercus.has(cle)) {
    apercus.set(cle, rendre(photoId, reglages, { tailleMax })
      .then((c) => c.convertToBlob({ type: 'image/jpeg', quality: 0.9 }))
      .then((b) => URL.createObjectURL(b)));
    if (apercus.size > 60) {
      const [ancienne, p] = apercus.entries().next().value;
      apercus.delete(ancienne);
      p.then((u) => setTimeout(() => URL.revokeObjectURL(u), 10000));
    }
  }
  return apercus.get(cle);
}

/* Une photo a-t-elle des réglages différents de l'original ? */
export function estModifiee(reglages) {
  const pareil = (a, b) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return Object.keys(REGLAGES_DEFAUT).some((k) => !['fond', 'ombre', 'marge', 'badgePos', 'badgeCouleur', 'filigraneOpacite', 'calquesV'].includes(k)
    && !pareil(reglages[k], REGLAGES_DEFAUT[k]));
}
