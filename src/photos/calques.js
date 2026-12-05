/* Objets séparés sur une photo détourée (« calques »).
   Le détourage peut garder plusieurs morceaux éloignés (plusieurs objets sur la même photo).
   On les sépare (zones d'un seul tenant, les petits bouts proches sont rattachés à leur objet),
   puis chaque objet peut être placé, tourné, agrandi, retourné, caché, passé devant ou derrière.

   Composition rangée dans les réglages de la photo :
   calques = [{ i, x, y, h, rot, miroir, cache }] dans l'ordre d'affichage (le dernier est devant)
     i : numéro de l'objet (de gauche à droite sur la photo), x, y : centre (0..1 du cadre),
     h : hauteur (part de la hauteur du cadre), rot : degrés.
   calquesV = version du masque pour laquelle la composition a été faite (si le détourage change, on repart de zéro). */

const MAX_OBJETS = 12;
const cacheZones = new Map();

const nouveauCanvas = (l, h) => new OffscreenCanvas(Math.max(1, Math.round(l)), Math.max(1, Math.round(h)));

/* Zones d'un seul tenant du masque (calcul en petit, mis en cache). */
function zones(decoupe, cle) {
  if (cle && cacheZones.has(cle)) return cacheZones.get(cle);
  const { width: lt, height: ht } = decoupe;
  const f = Math.min(1, 420 / Math.max(lt, ht));
  const l = Math.max(1, Math.round(lt * f)), hh = Math.max(1, Math.round(ht * f));
  const petit = nouveauCanvas(l, hh);
  const pc = petit.getContext('2d', { willReadFrequently: true });
  pc.drawImage(decoupe, 0, 0, l, hh);
  const a = pc.getImageData(0, 0, l, hh).data;
  const n = l * hh;
  const plein = new Uint8Array(n);
  for (let p = 0; p < n; p++) plein[p] = a[p * 4 + 3] > 24 ? 1 : 0;
  // On épaissit un peu : les morceaux très proches (une chaîne, des lettres) restent ensemble
  let dil = plein;
  for (let passe = 0; passe < 3; passe++) {
    const s = new Uint8Array(n);
    for (let y = 0; y < hh; y++) for (let x = 0; x < l; x++) {
      const p = y * l + x;
      s[p] = dil[p] || (x > 0 && dil[p - 1]) || (x < l - 1 && dil[p + 1]) || (y > 0 && dil[p - l]) || (y < hh - 1 && dil[p + l]) ? 1 : 0;
    }
    dil = s;
  }
  // Étiquetage (parcours en largeur)
  const etiq = new Int32Array(n).fill(-1);
  const comps = [];
  const file = new Int32Array(n);
  for (let p0 = 0; p0 < n; p0++) {
    if (!dil[p0] || etiq[p0] >= 0) continue;
    const id = comps.length;
    const c = { id, aire: 0, x0: l, y0: hh, x1: -1, y1: -1, sx: 0, sy: 0 };
    let tete = 0, queue = 0;
    file[queue++] = p0; etiq[p0] = id;
    while (tete < queue) {
      const p = file[tete++];
      const x = p % l, y = (p - x) / l;
      if (plein[p]) { c.aire++; c.sx += x; c.sy += y; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; }
      const v = [x > 0 ? p - 1 : -1, x < l - 1 ? p + 1 : -1, y > 0 ? p - l : -1, y < hh - 1 ? p + l : -1];
      for (const q of v) if (q >= 0 && dil[q] && etiq[q] < 0) { etiq[q] = id; file[queue++] = q; }
    }
    comps.push(c);
  }
  // Les miettes et le surplus sont rattachés à l'objet le plus proche
  const total = comps.reduce((s, c) => s + c.aire, 0) || 1;
  const tri = [...comps].filter((c) => c.aire > 0).sort((A, B) => B.aire - A.aire);
  const gardes = tri.filter((c, k) => k < MAX_OBJETS && (k === 0 || c.aire / total >= 0.004));
  const parent = new Map(comps.map((c) => [c.id, c.id]));
  for (const c of comps) {
    if (gardes.includes(c)) continue;
    const cx = c.aire ? c.sx / c.aire : (c.x0 + c.x1) / 2, cy = c.aire ? c.sy / c.aire : (c.y0 + c.y1) / 2;
    let mieux = gardes[0], dmin = Infinity;
    for (const g of gardes) {
      const dx = Math.max(g.x0 - cx, 0, cx - g.x1), dy = Math.max(g.y0 - cy, 0, cy - g.y1);
      const d = dx * dx + dy * dy;
      if (d < dmin) { dmin = d; mieux = g; }
    }
    if (!mieux) continue;
    parent.set(c.id, mieux.id);
    if (c.aire) { mieux.x0 = Math.min(mieux.x0, c.x0); mieux.y0 = Math.min(mieux.y0, c.y0); mieux.x1 = Math.max(mieux.x1, c.x1); mieux.y1 = Math.max(mieux.y1, c.y1); }
  }
  // De gauche à droite : numéros stables
  gardes.sort((A, B) => A.x0 - B.x0 || A.y0 - B.y0);
  const res = gardes.map((g) => {
    // masque de l'objet (en petit, zone épaissie : le vrai bord vient du détourage)
    const m = nouveauCanvas(l, hh);
    const mc = m.getContext('2d');
    const img = mc.createImageData(l, hh);
    for (let p = 0; p < n; p++) if (etiq[p] >= 0 && parent.get(etiq[p]) === g.id) img.data[p * 4 + 3] = 255;
    mc.putImageData(img, 0, 0);
    const marge = 4;
    return {
      x: Math.max(0, (g.x0 - marge) / f), y: Math.max(0, (g.y0 - marge) / f),
      x1: Math.min(lt, (g.x1 + 1 + marge) / f), y1: Math.min(ht, (g.y1 + 1 + marge) / f),
      masque: m, f,
    };
  });
  if (cle) {
    cacheZones.set(cle, res);
    if (cacheZones.size > 8) cacheZones.delete(cacheZones.keys().next().value);
  }
  return res;
}

/* Découpe chaque objet : [{ x, y, l, h, canvas }] (coordonnées dans la découpe). */
export function decouperObjets(decoupe, cle) {
  return zones(decoupe, cle).map((z) => {
    const x = Math.floor(z.x), y = Math.floor(z.y);
    const l = Math.max(1, Math.ceil(z.x1) - x), hh = Math.max(1, Math.ceil(z.y1) - y);
    const c = nouveauCanvas(l, hh);
    const cx = c.getContext('2d');
    cx.drawImage(decoupe, x, y, l, hh, 0, 0, l, hh);
    cx.globalCompositeOperation = 'destination-in';
    cx.imageSmoothingEnabled = false;
    cx.drawImage(z.masque, x * z.f, y * z.f, l * z.f, hh * z.f, 0, 0, l, hh);
    return { x, y, l, h: hh, canvas: c };
  });
}

/* Placement de départ : exactement comme sur la photo détourée (b = boîte de tous les objets). */
export function calquesParDefaut(objets, b, W, H, marge) {
  const libreL = W * (1 - 2 * marge), libreH = H * (1 - 2 * marge);
  const k = Math.min(libreL / b.l, libreH / b.h);
  const ox = (W - b.l * k) / 2, oy = (H - b.h * k) / 2 + H * marge * 0.25;
  return objets.map((o, i) => ({
    i, x: (ox + (o.x - b.x + o.l / 2) * k) / W, y: (oy + (o.y - b.y + o.h / 2) * k) / H,
    h: (o.h * k) / H, rot: 0, miroir: false, cache: false,
  }));
}

/* Range les objets côte à côte, posés sur la même ligne, en remplissant le cadre. */
export function rangerCoteACote(objets, calques, W, H, marge = 0.08) {
  const vis = calques.filter((c) => !c.cache && objets[c.i]);
  if (!vis.length) return calques;
  const ecart = 0.04 * W;
  const hautMax = Math.max(...vis.map((c) => objets[c.i].h));
  // à l'échelle commune (les tailles relatives sont gardées)
  const largeurTot = vis.reduce((s, c) => s + objets[c.i].l, 0);
  const k = Math.min((W * (1 - 2 * marge) - ecart * (vis.length - 1)) / largeurTot, (H * (1 - 2 * marge)) / hautMax);
  const total = largeurTot * k + ecart * (vis.length - 1);
  let x = (W - total) / 2;
  const sol = H / 2 + (hautMax * k) / 2;
  const places = new Map();
  for (const c of vis) {
    const o = objets[c.i];
    places.set(c, { x: (x + (o.l * k) / 2) / W, y: (sol - (o.h * k) / 2) / H, h: (o.h * k) / H, rot: 0 });
    x += o.l * k + ecart;
  }
  return calques.map((c) => (places.has(c) ? { ...c, ...places.get(c) } : c));
}

/* Géométrie d'un calque dans le cadre (px) : centre, taille, angle. */
export function geometrie(objet, c, W, H) {
  const hp = c.h * H, lp = (objet.l / objet.h) * hp;
  return { cx: c.x * W, cy: c.y * H, l: lp, h: hp, a: ((c.rot || 0) * Math.PI) / 180 };
}

/* Boîte englobante (droite) d'un calque tourné. */
export function boiteCalque(objet, c, W, H) {
  const g = geometrie(objet, c, W, H);
  const co = Math.abs(Math.cos(g.a)), si = Math.abs(Math.sin(g.a));
  const bl = g.l * co + g.h * si, bh = g.l * si + g.h * co;
  return { x: g.cx - bl / 2, y: g.cy - bh / 2, l: bl, h: bh };
}

/* Dessine un calque. */
export function dessinerCalque(ctx, objet, c, W, H) {
  const g = geometrie(objet, c, W, H);
  ctx.save();
  ctx.translate(g.cx, g.cy);
  ctx.rotate(g.a);
  if (c.miroir) ctx.scale(-1, 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(objet.canvas, -g.l / 2, -g.h / 2, g.l, g.h);
  ctx.restore();
}

/* Ombre au sol sous un calque. */
export function ombreCalque(ctx, boite, force) {
  if (force <= 0) return;
  const cx = boite.x + boite.l / 2, cy = boite.y + boite.h;
  const rx = boite.l * 0.48, ry = Math.max(3, Math.min(boite.h * 0.06, boite.l * 0.07));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(0,0,0,${0.55 * force})`);
  g.addColorStop(0.55, `rgba(0,0,0,${0.22 * force})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/* La composition enregistrée vaut-elle encore pour ce détourage ? */
export const compositionValide = (r, nbObjets) => Array.isArray(r.calques) && r.calques.length > 0
  && (r.calquesV ?? 0) === (r.masqueV ?? 0) && r.calques.every((c) => c.i < nbObjets);
