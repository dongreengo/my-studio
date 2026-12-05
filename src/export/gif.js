/* Encodeur GIF animé minimal (sans bibliothèque) : palette commune de 256 couleurs
   choisie parmi les couleurs les plus présentes, puis compression LZW standard. */

/* Palette par « coupe médiane » : on découpe l'ensemble des couleurs en 256 boîtes équilibrées. */
function palette(images) {
  const total = images.reduce((n, im) => n + im.data.length / 4, 0);
  const pas = Math.max(1, Math.floor(total / 60000));      // ~60 000 pixels suffisent
  const px = [];
  for (const img of images) {
    const d = img.data;
    for (let i = 0; i < d.length / 4; i += pas) px.push([d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]);
  }
  let boites = [px];
  while (boites.length < 256) {
    // la boîte la plus étendue sur un canal est coupée en deux à sa médiane
    let meilleure = -1, canal = 0, ecart = -1;
    boites.forEach((bx, i) => {
      if (bx.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let mn = 255, mx = 0;
        for (const p of bx) { if (p[c] < mn) mn = p[c]; if (p[c] > mx) mx = p[c]; }
        if (mx - mn > ecart) { ecart = mx - mn; meilleure = i; canal = c; }
      }
    });
    if (meilleure < 0 || ecart === 0) break;
    const bx = boites[meilleure].sort((p, q) => p[canal] - q[canal]);
    const m = bx.length >> 1;
    boites.splice(meilleure, 1, bx.slice(0, m), bx.slice(m));
  }
  const pal = boites.map((bx) => {
    const s = [0, 0, 0];
    for (const p of bx) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
    return s.map((v) => Math.round(v / Math.max(1, bx.length)));
  });
  while (pal.length < 256) pal.push([0, 0, 0]);
  return pal;
}

function indexer(img, pal, cache) {
  const d = img.data, n = d.length / 4;
  const res = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let idx = cache[k];
    if (idx === 255 && cache.ok[k] !== 1) {
      let mieux = 1e9; idx = 0;
      for (let j = 0; j < 256; j++) {
        const c = pal[j], dr = c[0] - r, dg = c[1] - g, db = c[2] - b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < mieux) { mieux = dist; idx = j; }
      }
      cache[k] = idx; cache.ok[k] = 1;
    }
    res[i] = idx;
  }
  return res;
}

/* Compression LZW du GIF (taille de code minimale 8). */
function lzw(indices) {
  const sortie = [];
  let tampon = 0, bits = 0;
  const ecrire = (code, taille) => {
    tampon |= code << bits; bits += taille;
    while (bits >= 8) { sortie.push(tampon & 255); tampon >>>= 8; bits -= 8; }
  };
  const EFFACER = 256, FIN = 257;
  let dico = new Map(), suivant = 258, taille = 9;
  ecrire(EFFACER, taille);
  let w = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i];
    const cle = w * 4096 + c;
    const existe = dico.get(cle);
    if (existe !== undefined) { w = existe; continue; }
    ecrire(w, taille);
    if (suivant < 4096) {
      dico.set(cle, suivant++);
      if (suivant > (1 << taille) && taille < 12) taille++;
    } else {
      ecrire(EFFACER, taille);
      dico = new Map(); suivant = 258; taille = 9;
    }
    w = c;
  }
  ecrire(w, taille);
  ecrire(FIN, taille);
  if (bits > 0) sortie.push(tampon & 255);
  return sortie;
}

/* images : ImageData[] de même taille ; delai en centièmes de seconde. Renvoie un Blob image/gif. */
export function creerGif(images, delai = 6) {
  const { width: l, height: h } = images[0];
  const pal = palette(images);
  const cache = new Uint8Array(1 << 18).fill(255);
  cache.ok = new Uint8Array(1 << 18);
  const o = [];
  const mot = (v) => o.push(v & 255, (v >> 8) & 255);
  o.push(...'GIF89a'.split('').map((c) => c.charCodeAt(0)));
  mot(l); mot(h); o.push(0xf7, 0, 0);                       // palette globale de 256 couleurs
  for (const [r, g, b] of pal) o.push(r, g, b);
  o.push(0x21, 0xff, 11, ...'NETSCAPE2.0'.split('').map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0); // boucle infinie
  for (const img of images) {
    o.push(0x21, 0xf9, 4, 0, delai & 255, delai >> 8, 0, 0);  // délai de l'image
    o.push(0x2c); mot(0); mot(0); mot(l); mot(h); o.push(0);
    o.push(8);
    const donnees = lzw(indexer(img, pal, cache));
    for (let i = 0; i < donnees.length; i += 255) {
      const bloc = donnees.slice(i, i + 255);
      o.push(bloc.length, ...bloc);
    }
    o.push(0);
  }
  o.push(0x3b);
  return new Blob([new Uint8Array(o)], { type: 'image/gif' });
}
