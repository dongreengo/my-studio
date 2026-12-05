/* Éclairage de mise en valeur (photos détourées surtout) :
   - lumière du fond : fond plus clair au centre (comme un spot sur le mur) ou plus sombre sur les bords,
   - spots : taches de lumière colorées, qu'on place où on veut (sur l'objet et sur le fond),
   - contour lumineux (contre-jour) : liseré de lumière sur le haut et les côtés de l'objet,
   - halo : lueur derrière l'objet,
   - reflet au sol : l'objet se reflète sous lui, comme sur une table brillante.
   Réglage « eclairage » de la photo : voir ECLAIRAGE_DEFAUT. */

export const ECLAIRAGE_DEFAUT = Object.freeze({
  fond: 0,            // -1..1 : négatif = bords du fond assombris, positif = centre éclairé
  halo: 0, haloCouleur: '#ffffff',
  contour: 0, contourCouleur: '#ffffff',
  reflet: 0,
  spots: [],          // [{ x, y, r, force, couleur, dir, ouverture }] (x, y, r : parts du cadre)
                      // dir (degrés, 0 = vers la droite, 90 = vers le bas) : spot directionnel, en cône ;
                      // absent ou null = spot rond. ouverture : largeur du cône en degrés.
});

export const COULEURS_LUMIERE = [['#ffffff', 'Blanche'], ['#fff1d6', 'Chaude'], ['#dbe9ff', 'Froide'], ['#ffb066', 'Orangée'], ['#7fb2ff', 'Bleue'], ['#ff8fc7', 'Rose'], ['#9dffb0', 'Verte']];

/* Ambiances toutes prêtes (fond : couleur de fond conseillée, facultative). */
export const AMBIANCES = {
  aucune: { libelle: 'Aucune', e: {} },
  studio: { libelle: 'Studio', e: { fond: 0.45, contour: 0.15, spots: [{ x: 0.28, y: 0.12, r: 0.65, force: 0.35, couleur: '#fff8ee' }] } },
  spot: { libelle: 'Spot', e: { fond: 0.8, spots: [{ x: 0.5, y: 0.04, r: 0.55, force: 0.55, couleur: '#fff1d6' }] }, fond: '#e9e6e1' },
  douce: { libelle: 'Lumière douce', e: { fond: 0.35, spots: [{ x: 0.15, y: 0.25, r: 0.8, force: 0.22, couleur: '#ffffff' }, { x: 0.85, y: 0.25, r: 0.8, force: 0.22, couleur: '#ffffff' }] } },
  contreJour: { libelle: 'Contre-jour', e: { contour: 0.75, halo: 0.45, fond: -0.3 }, fond: '#2a2a30' },
  dramatique: { libelle: 'Dramatique', e: { fond: -0.85, contour: 0.4, spots: [{ x: 0.5, y: 0.1, r: 0.5, force: 0.6, couleur: '#fff1d6' }] }, fond: '#17171b' },
  scene: { libelle: 'Scène', e: { fond: -0.7, contour: 0.3, spots: [
    { x: 0.08, y: -0.05, r: 1.05, force: 0.5, couleur: '#fff1d6', dir: 58, ouverture: 30 },
    { x: 0.92, y: -0.05, r: 1.05, force: 0.4, couleur: '#dbe9ff', dir: 122, ouverture: 30 }] }, fond: '#1c1a1b' },
  projecteur: { libelle: 'Projecteur', e: { fond: -0.35, spots: [{ x: 0.02, y: 0.02, r: 1.2, force: 0.55, couleur: '#fff8ee', dir: 42, ouverture: 38 }] } },
  vitrine: { libelle: 'Vitrine', e: { fond: 0.5, reflet: 0.35, spots: [{ x: 0.5, y: 0.0, r: 0.6, force: 0.35, couleur: '#ffffff' }] } },
  neon: { libelle: 'Néon', e: { fond: -0.5, halo: 0.7, haloCouleur: '#7fb2ff', contour: 0.6, contourCouleur: '#ff8fc7' }, fond: '#141420' },
};

export const lireEclairage = (r) => ({ ...ECLAIRAGE_DEFAUT, ...(r.eclairage || {}) });
export const aEclairage = (e) => !!(e.fond || e.halo || e.contour || e.reflet || e.spots?.length);

const toile = (l, h) => new OffscreenCanvas(Math.max(1, Math.round(l)), Math.max(1, Math.round(h)));
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
};

/* Lumière sur le fond (à faire juste après avoir peint le fond). */
export function eclairerFond(ctx, W, H, e) {
  const u = Math.max(W, H);
  if (e.fond > 0) {
    const g = ctx.createRadialGradient(W / 2, H * 0.38, 0, W / 2, H * 0.38, u * 0.75);
    g.addColorStop(0, rgba('#ffffff', e.fond * 0.75)); g.addColorStop(0.6, rgba('#ffffff', e.fond * 0.15)); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // et des bords un peu plus sombres pour le relief
    const v = ctx.createRadialGradient(W / 2, H / 2, u * 0.35, W / 2, H / 2, u * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, rgba('#000000', e.fond * 0.22));
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  } else if (e.fond < 0) {
    const v = ctx.createRadialGradient(W / 2, H * 0.45, u * 0.15, W / 2, H * 0.45, u * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, rgba('#000000', -e.fond * 0.85));
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }
  // les spots éclairent aussi le fond (plus doucement)
  for (const s of e.spots || []) tache(ctx, W, H, s, 0.55);
}

function tache(ctx, W, H, s, k = 1) {
  const R = (s.r || 0.5) * Math.max(W, H);
  const c = s.couleur || '#ffffff';
  // un faisceau concentre la lumière : plus fort qu'un spot rond, et il éclaire bien le fond
  const f = (s.force ?? 0.4) * (s.dir == null ? k : Math.min(1, k + 0.3) * 1.5);
  const sx = s.x * W, sy = s.y * H;
  if (s.dir == null) {
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
    g.addColorStop(0, rgba(c, f)); g.addColorStop(0.45, rgba(c, f * 0.45)); g.addColorStop(1, rgba(c, 0));
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
    return;
  }
  // Spot directionnel : faisceau en cône depuis la source, bords adoucis, plus fort au centre du faisceau
  const t = toile(W, H);
  const tc = t.getContext('2d');
  const a = (s.dir * Math.PI) / 180, demi = (Math.max(4, Math.min(150, s.ouverture ?? 40)) * Math.PI) / 360;
  const g = tc.createRadialGradient(sx, sy, 0, sx, sy, R);
  g.addColorStop(0, rgba(c, f)); g.addColorStop(0.55, rgba(c, f * 0.6)); g.addColorStop(1, rgba(c, 0));
  const flou = Math.max(2, R * Math.tan(demi) * 0.1);
  tc.filter = `blur(${flou}px)`;
  tc.fillStyle = g;
  tc.beginPath(); tc.moveTo(sx, sy); tc.arc(sx, sy, R, a - demi, a + demi); tc.closePath(); tc.fill();
  // cœur du faisceau, plus lumineux
  tc.globalAlpha = 0.55;
  tc.beginPath(); tc.moveTo(sx, sy); tc.arc(sx, sy, R * 0.9, a - demi * 0.45, a + demi * 0.45); tc.closePath(); tc.fill();
  ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.drawImage(t, 0, 0); ctx.restore();
}

/* Derrière les objets : halo et reflet au sol. calque = objets seuls (fond transparent), boites = zones des objets. */
export function derriereObjets(ctx, calque, W, H, e, boites) {
  const u = Math.min(W, H);
  if (e.reflet > 0) {
    for (const b of boites) {
      const t = toile(b.l, b.h);
      const tc = t.getContext('2d');
      tc.translate(0, b.h); tc.scale(1, -1);
      // chaque objet se reflète seul (pas les voisins qui débordent dans sa zone)
      if (b.dessiner) { tc.translate(-b.x, -b.y); b.dessiner(tc); } else tc.drawImage(calque, b.x, b.y, b.l, b.h, 0, 0, b.l, b.h);
      tc.setTransform(1, 0, 0, 1, 0, 0);
      tc.globalCompositeOperation = 'destination-in';
      const g = tc.createLinearGradient(0, 0, 0, b.h * 0.45);
      g.addColorStop(0, `rgba(0,0,0,${Math.min(1, e.reflet * 0.9)})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      tc.fillStyle = g; tc.fillRect(0, 0, b.l, b.h);
      ctx.drawImage(t, b.x, b.y + b.h + u * 0.004);
    }
  }
  if (e.halo > 0) {
    const t = toile(W, H);
    const tc = t.getContext('2d');
    tc.filter = `blur(${u * 0.045}px)`; tc.drawImage(calque, 0, 0); tc.filter = 'none';
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = e.haloCouleur || '#fff'; tc.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalAlpha = Math.min(1, e.halo);
    ctx.drawImage(t, 0, 0);
    if (e.halo > 0.5) ctx.drawImage(t, 0, 0);
    ctx.restore();
  }
}

/* Sur les objets : spots et contour lumineux (seulement là où il y a un objet). */
export function surObjets(calque, W, H, e) {
  const cc = calque.getContext('2d');
  const u = Math.min(W, H);
  if (e.spots?.length) {
    const t = toile(W, H);
    const tc = t.getContext('2d');
    tc.drawImage(calque, 0, 0);
    for (const s of e.spots) tache(tc, W, H, s, 1);
    tc.globalCompositeOperation = 'destination-in'; tc.drawImage(calque, 0, 0);
    cc.globalCompositeOperation = 'copy'; cc.drawImage(t, 0, 0); cc.globalCompositeOperation = 'source-over';
  }
  if (e.contour > 0) {
    const ep = u * 0.012;
    // silhouette blanche, moins la silhouette floutée et décalée vers le bas = liseré en haut et sur les côtés
    const t = toile(W, H);
    const tc = t.getContext('2d');
    tc.drawImage(calque, 0, 0);
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = '#fff'; tc.fillRect(0, 0, W, H);
    tc.globalCompositeOperation = 'destination-out';
    tc.filter = `blur(${ep}px)`; tc.drawImage(calque, 0, ep * 1.4); tc.filter = 'none';
    tc.globalCompositeOperation = 'source-in'; tc.fillStyle = e.contourCouleur || '#fff'; tc.fillRect(0, 0, W, H);
    const flou = toile(W, H);
    const fc = flou.getContext('2d');
    fc.filter = `blur(${ep * 0.5}px)`; fc.drawImage(t, 0, 0); fc.filter = 'none';
    cc.save(); cc.globalCompositeOperation = 'source-atop'; cc.globalAlpha = Math.min(1, e.contour * 1.3);
    cc.drawImage(flou, 0, 0);
    if (e.contour > 0.6) cc.drawImage(flou, 0, 0);
    cc.restore();
  }
}

/* Photo non détourée : seuls les spots et la lumière centrale s'appliquent, sur toute l'image. */
export function eclairerPhoto(canvas, e) {
  if (!e.spots?.length && !e.fond) return;
  const ctx = canvas.getContext('2d');
  const { width: W, height: H } = canvas;
  for (const s of e.spots || []) tache(ctx, W, H, s, 0.9);
  if (e.fond) {
    const u = Math.max(W, H);
    const v = ctx.createRadialGradient(W / 2, H / 2, u * 0.25, W / 2, H / 2, u * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, rgba('#000000', Math.abs(e.fond) * 0.45));
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }
}
