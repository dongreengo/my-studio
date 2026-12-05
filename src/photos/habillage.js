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

/* Loupe : un rond agrandi sur le défaut, relié au point par un trait. */
function loupe(ctx, W, H, r) {
  const { x, y, z = 2.5 } = r.loupe;
  const u = Math.min(W, H);
  const R = u * 0.17;
  const px = x * W, py = y * H;
  // la loupe se place dans le coin le plus éloigné du point
  const cx = px < W / 2 ? W - R - u * 0.04 : R + u * 0.04;
  const cy = py < H / 2 ? H - R - u * 0.04 : R + u * 0.04;
  const copie = new OffscreenCanvas(W, H);
  copie.getContext('2d').drawImage(ctx.canvas, 0, 0);
  ctx.save();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = u * 0.008;
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = u * 0.02;
  ctx.beginPath(); ctx.arc(px, py, R / z, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  const a = Math.atan2(cy - py, cx - px);
  ctx.moveTo(px + Math.cos(a) * R / z, py + Math.sin(a) * R / z);
  ctx.lineTo(cx - Math.cos(a) * R, cy - Math.sin(a) * R); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R - u * 0.004, 0, Math.PI * 2); ctx.clip();
  const s = R / z;
  ctx.drawImage(copie, px - s, py - s, s * 2, s * 2, cx - R, cy - R, R * 2, R * 2);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = u * 0.01;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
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

export const aHabillage = (r) => !!(r.badge?.trim() || r.dimL || r.dimH || r.loupe || r.filigrane?.trim());

/* Dessine la mise en valeur sur le canvas final. boite = zone de l'objet (photo détourée). */
export function habiller(canvas, r, boite) {
  if (!aHabillage(r)) return canvas;
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  if (r.loupe) loupe(ctx, W, H, r);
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
