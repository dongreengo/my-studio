/* Mise en valeur, dessinée par-dessus la photo finale (non destructif, rejoué à chaque rendu) :
   badge (« Neuf », « Lot »…), dimensions (flèches + cotes), loupe sur un défaut, filigrane.
   Et le collage : une nouvelle photo qui assemble 2 à 4 photos. */

const POLICE = '"Inter", system-ui, sans-serif';
const POLICE_TITRE = '"Bricolage Grotesque", "Inter", system-ui, sans-serif';

export const BADGES = ['Neuf', 'Comme neuf', 'Très bon état', 'Lot', 'Prix ferme', 'Envoi rapide', 'Fait main', 'Vintage'];
export const COULEURS_BADGE = ['#D9481C', '#1C1A1B', '#16a34a', '#2563eb', '#ffffff'];

function arrondi(ctx, x, y, l, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + l, y, x + l, y + h, r); ctx.arcTo(x + l, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + l, y, r); ctx.closePath();
}
const clair = (c) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 160; };

function badge(ctx, W, H, r) {
  const u = Math.min(W, H);
  const t = Math.round(u * 0.045);
  ctx.font = `700 ${t}px ${POLICE_TITRE}`;
  const texte = r.badge.trim();
  const pl = t * 0.7, ph = t * 0.45;
  const l = ctx.measureText(texte).width + pl * 2, h = t + ph * 2;
  const m = u * 0.035;
  const x = r.badgePos.includes('d') ? W - m - l : m;
  const y = r.badgePos.includes('b') ? H - m - h : m;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = t * 0.4; ctx.shadowOffsetY = t * 0.08;
  ctx.fillStyle = r.badgeCouleur;
  arrondi(ctx, x, y, l, h, h / 2); ctx.fill();
  ctx.restore();
  ctx.fillStyle = clair(r.badgeCouleur) ? '#1C1A1B' : '#ffffff';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillText(texte, x + l / 2, y + h / 2 + t * 0.04);
}

/* Flèche à deux pointes avec sa cote au milieu. */
function cote(ctx, x1, y1, x2, y2, texte, t, fond) {
  const a = Math.atan2(y2 - y1, x2 - x1), p = t * 0.55;
  ctx.save();
  ctx.strokeStyle = '#1C1A1B'; ctx.fillStyle = '#1C1A1B'; ctx.lineWidth = Math.max(1.5, t * 0.09); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  for (const [x, y, s] of [[x1, y1, 1], [x2, y2, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + s * p * Math.cos(a - 0.45), y + s * p * Math.sin(a - 0.45));
    ctx.lineTo(x + s * p * Math.cos(a + 0.45), y + s * p * Math.sin(a + 0.45));
    ctx.closePath(); ctx.fill();
  }
  ctx.font = `600 ${t}px ${POLICE}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const l = ctx.measureText(texte).width + t * 0.8;
  ctx.translate(mx, my);
  if (Math.abs(a) > Math.PI / 4) ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = fond; arrondi(ctx, -l / 2, -t * 0.75, l, t * 1.5, t * 0.4); ctx.fill();
  ctx.fillStyle = '#1C1A1B'; ctx.fillText(texte, 0, t * 0.04);
  ctx.restore();
}

function dimensions(ctx, W, H, r, boite) {
  const b = boite || { x: W * 0.08, y: H * 0.08, l: W * 0.84, h: H * 0.84 };
  const t = Math.round(Math.min(W, H) * 0.032);
  const ecart = t * 1.4;
  const fond = r.detoure ? r.fond : 'rgba(255,255,255,.9)';
  if (r.dimL) {
    const y = Math.min(H - t * 1.2, b.y + b.h + ecart);
    cote(ctx, b.x, y, b.x + b.l, y, r.dimL, t, fond);
  }
  if (r.dimH) {
    const x = Math.min(W - t * 1.2, b.x + b.l + ecart);
    cote(ctx, x, b.y, x, b.y + b.h, r.dimH, t, fond);
  }
}

/* ----- Loupes sur les défauts -----
   Chaque loupe : { x, y } = point du défaut (0..1), { bx, by } = centre de la bulle (0..1, null = placement auto),
   z = grossissement, t = taille de la bulle (part du petit côté), texte = annotation, ou = 'dans' | 'cote'. */
export const LOUPE_DEFAUT = { z: 2.5, t: 0.17, texte: '', ou: 'cote', bx: null, by: null };

/* Liste des loupes d'une photo (l'ancienne loupe unique est reprise). */
export function loupesDe(r) {
  const l = Array.isArray(r.loupes) ? r.loupes : [];
  return l.length || !r.loupe ? l : [{ ...r.loupe }];
}

/* Place automatiquement les bulles sans position, dans les coins libres les plus éloignés du point. */
export function placerLoupes(loupes, W, H) {
  const u = Math.min(W, H);
  const prises = [];
  return loupes.map((l0) => {
    const l = { ...LOUPE_DEFAUT, ...l0 };
    const R = u * l.t;
    if (l.bx == null || l.by == null) {
      // bord le plus proche du défaut sans le cacher : les traits restent courts et ne se croisent pas
      const m = R + u * 0.04;
      const coins = [[m, m], [W / 2, m], [W - m, m], [W - m, H / 2], [W - m, H - m], [W / 2, H - m], [m, H - m], [m, H / 2]];
      const px = l.x * W, py = l.y * H;
      const libres = coins.filter(([cx, cy]) => !prises.some(([qx, qy, qR]) => Math.hypot(qx - cx, qy - cy) < R + qR + u * 0.02));
      const loin = (libres.length ? libres : coins).filter(([cx, cy]) => Math.hypot(cx - px, cy - py) > R * 1.4);
      const choix = (loin.length ? loin : libres.length ? libres : coins).sort((A, B) => Math.hypot(A[0] - px, A[1] - py) - Math.hypot(B[0] - px, B[1] - py))[0];
      l.bx = choix[0] / W; l.by = choix[1] / H;
    }
    prises.push([l.bx * W, l.by * H, R]);
    return l;
  });
}

/* Découpe un texte en lignes qui tiennent dans une largeur donnée. */
function lignes(ctx, texte, largeur, max = 3) {
  const mots = texte.split(/\s+/).filter(Boolean), res = [];
  let ligne = '';
  for (const m of mots) {
    const essai = ligne ? `${ligne} ${m}` : m;
    if (ctx.measureText(essai).width > largeur && ligne) { res.push(ligne); ligne = m; } else ligne = essai;
  }
  if (ligne) res.push(ligne);
  if (res.length > max) { res.length = max; res[max - 1] += '…'; }
  return res;
}

/* Dessine toutes les loupes. La copie est prise avant : une loupe ne grossit jamais une autre loupe. */
export function dessinerLoupes(ctx, W, H, liste, { choisie = -1 } = {}) {
  if (!liste.length) return;
  const u = Math.min(W, H);
  const copie = new OffscreenCanvas(W, H);
  copie.getContext('2d').drawImage(ctx.canvas, 0, 0);
  const loupes = placerLoupes(liste, W, H);
  // 1) traits et cercles sur les défauts (sous les bulles)
  for (const l of loupes) {
    const R = u * l.t, px = l.x * W, py = l.y * H, cx = l.bx * W, cy = l.by * H, rp = R / l.z;
    ctx.save();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = u * 0.007;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = u * 0.015;
    ctx.beginPath(); ctx.arc(px, py, rp, 0, Math.PI * 2); ctx.stroke();
    const a = Math.atan2(cy - py, cx - px), d = Math.hypot(cx - px, cy - py);
    if (d > R + rp) {
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * rp, py + Math.sin(a) * rp);
      ctx.lineTo(cx - Math.cos(a) * R, cy - Math.sin(a) * R); ctx.stroke();
    }
    ctx.restore();
  }
  // 2) bulles agrandies + annotations
  loupes.forEach((l, i) => {
    const R = u * l.t, px = l.x * W, py = l.y * H, cx = l.bx * W, cy = l.by * H, s = R / l.z;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = u * 0.02;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R - u * 0.004, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(copie, px - s, py - s, s * 2, s * 2, cx - R, cy - R, R * 2, R * 2);
    const texte = l.texte?.trim();
    if (texte && l.ou === 'dans') {
      // bandeau sombre en bas de la bulle
      const tp = Math.max(10, R * 0.2);
      ctx.font = `600 ${tp}px ${POLICE}`;
      const ls = lignes(ctx, texte, R * 1.5, 2);
      const hb = ls.length * tp * 1.2 + tp * 0.7;
      ctx.fillStyle = 'rgba(20,20,24,.72)';
      ctx.fillRect(cx - R, cy + R - hb - R * 0.08, R * 2, hb + R * 0.08);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ls.forEach((t, k) => ctx.fillText(t, cx, cy + R - hb - R * 0.08 + tp * 0.35 + k * tp * 1.2));
    }
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = i === choisie ? '#e8541c' : '#ffffff'; ctx.lineWidth = u * 0.01;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    if (texte && l.ou !== 'dans') etiquette(ctx, W, H, u, texte, cx, cy, R);
  });
}

/* Étiquette à côté de la bulle : en dessous, ou au-dessus si la bulle touche le bas. */
function etiquette(ctx, W, H, u, texte, cx, cy, R) {
  const tp = Math.max(11, u * 0.032);
  ctx.save();
  ctx.font = `600 ${tp}px ${POLICE}`;
  const ls = lignes(ctx, texte, Math.max(R * 2.4, u * 0.3), 3);
  const lt = Math.max(...ls.map((t) => ctx.measureText(t).width)) + tp * 1.2;
  const ht = ls.length * tp * 1.25 + tp * 0.6;
  let y = cy + R + tp * 0.5;
  if (y + ht > H - 4) y = cy - R - tp * 0.5 - ht;
  const x = Math.min(W - lt - 4, Math.max(4, cx - lt / 2));
  ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = u * 0.012;
  ctx.fillStyle = 'rgba(255,255,255,.96)';
  ctx.beginPath(); ctx.roundRect(x, y, lt, ht, tp * 0.5); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#1b1b1f'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ls.forEach((t, k) => ctx.fillText(t, x + lt / 2, y + tp * 0.35 + k * tp * 1.25));
  ctx.restore();
}

function filigrane(ctx, W, H, r) {
  const t = Math.round(Math.min(W, H) * 0.03);
  ctx.save();
  ctx.globalAlpha = r.filigraneOpacite;
  ctx.font = `600 ${t}px ${POLICE}`;
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = t * 0.12;
  ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  const x = W - t * 0.8, y = H - t * 0.6;
  ctx.strokeText(r.filigrane, x, y); ctx.fillText(r.filigrane, x, y);
  ctx.restore();
}

export const aHabillage = (r) => !!(r.badge?.trim() || r.dimL || r.dimH || loupesDe(r).length || r.filigrane?.trim());

/* Dessine la mise en valeur sur le canvas final. boite = zone de l'objet (photo détourée). */
export function habiller(canvas, r, boite) {
  if (!aHabillage(r)) return canvas;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const ls = loupesDe(r);
  if (ls.length) dessinerLoupes(ctx, W, H, ls);
  if (r.dimL || r.dimH) dimensions(ctx, W, H, r, boite);
  if (r.badge?.trim()) badge(ctx, W, H, r);
  if (r.filigrane?.trim()) filigrane(ctx, W, H, r);
  return canvas;
}

/* Collage : 2 à 4 images (canvas) assemblées sur un carré, avec un fin séparateur blanc. */
export function collage(images, taille = 2000) {
  const n = images.length;
  const c = new OffscreenCanvas(taille, taille);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, taille, taille);
  const e = Math.round(taille * 0.008);
  const cases = n === 2 ? [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]]
    : n === 3 ? [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]]
      : [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]];
  images.slice(0, 4).forEach((img, i) => {
    const [fx, fy, fl, fh] = cases[i];
    const x = fx * taille + e, y = fy * taille + e, l = fl * taille - 2 * e, h = fh * taille - 2 * e;
    // remplit la case (recadrage au centre)
    const k = Math.max(l / img.width, h / img.height);
    const sl = l / k, sh = h / k;
    ctx.drawImage(img, (img.width - sl) / 2, (img.height - sh) / 2, sl, sh, x, y, l, h);
  });
  return c;
}
