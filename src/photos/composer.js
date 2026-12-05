/* Écran « Composer » : chaque objet détouré de la photo se travaille à part.
   Toucher un objet le sélectionne ; on le glisse pour le déplacer, la poignée ronde du coin l'agrandit,
   la poignée du haut le fait tourner (aimantée tous les 45° ; Maj pour tourner librement).
   Liste des objets : cacher, passer devant / derrière, retourner, remettre en place.
   « Une photo par objet » : chaque objet devient une photo détourée à lui tout seul. */
import { h, uid } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import { reglagesDe, preparerComposition, CADRES, REGLAGES_DEFAUT } from './rendu.js';
import { modifierReglages } from './photos.js';
import { rangerCoteACote, geometrie, boiteCalque, dessinerCalque, ombreCalque } from './calques.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';

export async function ouvrirComposer(objetId, photoId) {
  const r0 = reglagesDe(depot.obtenirObjet(objetId), photoId);
  if (!r0.detoure) { toast('Enlève d’abord le fond : chaque objet gardé devient un calque.'); return; }
  let cadre = r0.cadre === 'original' || r0.cadre === 'objet' ? '1:1' : r0.cadre;
  let prep = await preparerComposition(photoId, { ...r0, cadre });
  if (!prep) return;
  let { objets, W, H } = prep;
  let calques = prep.calques;
  let choisi = calques.length === 1 ? 0 : -1;       // indice dans « calques »
  const alphas = objets.map((o) => o.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, o.canvas.width, o.canvas.height).data);
  const pile = [], pileRetablir = [];

  const vue = h('canvas', { class: 'composer-vue', width: W, height: H });
  const vc = vue.getContext('2d');
  const scene = h('div', { class: 'recadrage-scene composer-scene' }, vue);
  const liste = h('div', { class: 'composer-liste' });
  const sortieTaille = h('output'), sortieRot = h('output');
  const curTaille = h('input', { type: 'range', min: 0.05, max: 1.2, step: 0.01, 'aria-label': 'Taille', oninput: (e) => modifier({ h: Number(e.target.value) }, true) });
  const curRot = h('input', { type: 'range', min: -180, max: 180, step: 1, 'aria-label': 'Rotation', oninput: (e) => modifier({ rot: Number(e.target.value) }, true) });
  const bt = (lib, ico, fn, titre) => h('button', { class: 'btn petit', type: 'button', title: titre || lib, onclick: fn }, ico ? h('span', { html: icone(ico, 16) }) : null, lib);
  const outilsObjet = h('div', { class: 'editeur-groupe composer-objet' },
    h('span', { class: 'titre-groupe' }, 'Objet choisi'),
    h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, 'Taille', sortieTaille), curTaille),
    h('label', { class: 'curseur editeur-reglette' }, h('span', { class: 'etiquette' }, 'Rotation', sortieRot), curRot),
    bt('↺ 90°', null, () => modifier({ rot: normaliser((cal().rot || 0) - 90) })),
    bt('↻ 90°', null, () => modifier({ rot: normaliser((cal().rot || 0) + 90) })),
    bt('⇋ Retourner', null, () => modifier({ miroir: !cal().miroir })),
    bt('Devant', null, () => ordre(1)), bt('Derrière', null, () => ordre(-1)),
    bt('Remettre en place', null, () => { const d = prep.defaut.find((x) => x.i === cal().i); if (d) modifier({ ...d, cache: false }); }),
    bt('Cacher', null, () => modifier({ cache: true })));
  const segCadre = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Format' },
    ...Object.entries(CADRES).filter(([k]) => k !== 'original').map(([k]) => h('button', { type: 'button', role: 'radio', 'data-cadre': k, onclick: () => changerCadre(k) }, k)));
  const general = h('div', { class: 'editeur-groupe' },
    h('span', { class: 'titre-groupe' }, 'Format'), segCadre,
    h('span', { class: 'sep' }),
    bt('Ranger côte à côte', null, () => { etape(); calques = rangerCoteACote(objets, calques, W, H); dessiner(); }),
    bt('Comme sur la photo', null, () => { etape(); calques = prep.defaut.map((c) => ({ ...c })); dessiner(); }),
    bt('Une photo par objet', 'photo', () => separer(), 'Chaque objet devient une photo détourée à lui tout seul'));
  const aide = h('p', { class: 'editeur-aide' });
  const btAnnuler = h('button', { class: 'btn-ico', type: 'button', title: 'Annuler (Ctrl+Z)', 'aria-label': 'Annuler', html: icone('annuler'), onclick: () => annulerEtape() });
  const btRetablir = h('button', { class: 'btn-ico', type: 'button', title: 'Rétablir (Ctrl+Y)', 'aria-label': 'Rétablir', html: icone('retablir'), onclick: () => retablirEtape() });

  const dialogue = h('dialog', { class: 'editeur recadrage composer', 'aria-label': 'Composer' },
    h('header', { class: 'editeur-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('strong', {}, 'Composer : objets séparés'),
      h('div', { class: 'rangee' }, btAnnuler, btRetablir,
        h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Valider'))),
    h('div', { class: 'editeur-corps' }, scene, liste),
    h('footer', { class: 'editeur-outils composer-pied' }, outilsObjet, general, aide));

  const cal = () => calques[choisi];
  const normaliser = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

  function etape() { pile.push(JSON.stringify(calques)); if (pile.length > 40) pile.shift(); pileRetablir.length = 0; }
  function annulerEtape() { if (!pile.length) return; pileRetablir.push(JSON.stringify(calques)); calques = JSON.parse(pile.pop()); if (choisi >= calques.length) choisi = -1; dessiner(); }
  function retablirEtape() { if (!pileRetablir.length) return; pile.push(JSON.stringify(calques)); calques = JSON.parse(pileRetablir.pop()); dessiner(); }

  let dernierFusion = 0;
  function modifier(champs, fusion = false) {
    if (choisi < 0) return;
    // les réglettes ne créent qu'une étape par geste
    if (!fusion || Date.now() - dernierFusion > 800) etape();
    dernierFusion = fusion ? Date.now() : 0;
    Object.assign(calques[choisi], champs);
    dessiner();
  }
  function ordre(sens) {
    if (choisi < 0) return;
    const j = Math.max(0, Math.min(calques.length - 1, choisi + sens));
    if (j === choisi) return;
    etape();
    const [c] = calques.splice(choisi, 1); calques.splice(j, 0, c); choisi = j;
    dessiner();
  }
  async function changerCadre(k) {
    if (k === cadre) return;
    cadre = k;
    const p2 = await preparerComposition(photoId, { ...r0, cadre, calques: null });
    if (!p2) return;
    // positions et tailles relatives au cadre : elles suivent le nouveau format
    W = p2.W; H = p2.H; prep.defaut = p2.defaut;
    vue.width = W; vue.height = H;
    dessiner();
  }

  /* ----- Affichage ----- */
  function dessiner() {
    vc.clearRect(0, 0, W, H);
    vc.fillStyle = r0.fond === 'transparent' ? '#ffffff' : r0.fond; vc.fillRect(0, 0, W, H);
    for (const c of calques) { const o = objets[c.i]; if (o && !c.cache) ombreCalque(vc, boiteCalque(o, c, W, H), r0.ombre); }
    for (const c of calques) { const o = objets[c.i]; if (o && !c.cache) dessinerCalque(vc, o, c, W, H); }
    if (choisi >= 0 && !cal().cache) cadreChoisi();
    majListe();
  }
  const echelle = () => vue.getBoundingClientRect().width / W || 1;
  function poignees() {
    const c = cal(), g = geometrie(objets[c.i], c, W, H);
    const co = Math.cos(g.a), si = Math.sin(g.a);
    const pt = (lx, ly) => [g.cx + lx * co - ly * si, g.cy + lx * si + ly * co];
    const s = 1 / echelle();
    return { g, pt, coin: pt(g.l / 2, g.h / 2), haut: pt(0, -g.h / 2 - 28 * s), bordHaut: pt(0, -g.h / 2), coins: [pt(-g.l / 2, -g.h / 2), pt(g.l / 2, -g.h / 2), pt(g.l / 2, g.h / 2), pt(-g.l / 2, g.h / 2)] };
  }
  function cadreChoisi() {
    const p = poignees(), s = 1 / echelle();
    vc.save();
    vc.strokeStyle = '#e8541c'; vc.lineWidth = 2 * s; vc.setLineDash([7 * s, 5 * s]);
    vc.beginPath(); p.coins.forEach(([x, y], i) => (i ? vc.lineTo(x, y) : vc.moveTo(x, y))); vc.closePath(); vc.stroke();
    vc.setLineDash([]);
    vc.beginPath(); vc.moveTo(...p.bordHaut); vc.lineTo(...p.haut); vc.stroke();
    for (const [x, y] of [p.coin, p.haut]) {
      vc.fillStyle = '#fff'; vc.beginPath(); vc.arc(x, y, 9 * s, 0, Math.PI * 2); vc.fill(); vc.stroke();
    }
    vc.restore();
  }
  function majListe() {
    liste.replaceChildren(h('strong', { class: 'titre-groupe' }, `Objets (${calques.length})`),
      ...[...calques.keys()].reverse().map((k) => {
        const c = calques[k], o = objets[c.i];
        const mini = h('canvas', { width: 48, height: 48 });
        if (o) { const m = mini.getContext('2d'); const f = Math.min(44 / o.l, 44 / o.h); m.drawImage(o.canvas, (48 - o.l * f) / 2, (48 - o.h * f) / 2, o.l * f, o.h * f); }
        return h('div', { class: 'calque-ligne', 'aria-selected': String(k === choisi) },
          h('button', { type: 'button', class: 'calque-choix', onclick: () => { choisi = k; dessiner(); } }, mini, `Objet ${c.i + 1}`),
          h('button', { type: 'button', class: 'btn-ico petit', title: c.cache ? 'Montrer' : 'Cacher', 'aria-label': c.cache ? 'Montrer' : 'Cacher',
            onclick: () => { etape(); c.cache = !c.cache; dessiner(); } }, c.cache ? '◌' : '●'));
      }));
    outilsObjet.classList.toggle('inactif', choisi < 0);
    outilsObjet.querySelectorAll('button, input').forEach((el) => { el.disabled = choisi < 0; });
    if (choisi >= 0) {
      curTaille.value = cal().h; sortieTaille.textContent = `${Math.round(cal().h * 100)} %`;
      curRot.value = cal().rot || 0; sortieRot.textContent = `${Math.round(cal().rot || 0)}°`;
    }
    segCadre.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.cadre === cadre)));
    btAnnuler.disabled = !pile.length; btRetablir.disabled = !pileRetablir.length;
    aide.textContent = objets.length < 2
      ? 'Un seul objet sur cette photo. Tu peux quand même le déplacer, le tourner, l’agrandir.'
      : 'Touche un objet pour le choisir, glisse-le pour le déplacer. Poignée du coin : taille. Poignée du haut : rotation (Maj = libre).';
  }

  /* ----- Gestes ----- */
  const versCadre = (e) => { const r = vue.getBoundingClientRect(); return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)]; };
  function toucheObjet([x, y]) {
    for (let k = calques.length - 1; k >= 0; k--) {
      const c = calques[k], o = objets[c.i];
      if (!o || c.cache) continue;
      const g = geometrie(o, c, W, H);
      const dx = x - g.cx, dy = y - g.cy;
      let lx = dx * Math.cos(-g.a) - dy * Math.sin(-g.a), ly = dx * Math.sin(-g.a) + dy * Math.cos(-g.a);
      if (c.miroir) lx = -lx;
      const u = Math.floor((lx / g.l + 0.5) * o.l), v = Math.floor((ly / g.h + 0.5) * o.h);
      if (u < 0 || v < 0 || u >= o.l || v >= o.h) continue;
      if (alphas[c.i][(v * o.canvas.width + u) * 4 + 3] > 30) return k;
    }
    return -1;
  }
  let geste = null;
  vue.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = versCadre(e), s = 1 / echelle();
    if (choisi >= 0 && !cal().cache) {
      const q = poignees();
      if (Math.hypot(p[0] - q.coin[0], p[1] - q.coin[1]) < 16 * s) { etape(); geste = { type: 'taille', d0: Math.hypot(p[0] - q.g.cx, p[1] - q.g.cy), h0: cal().h }; vue.setPointerCapture(e.pointerId); return; }
      if (Math.hypot(p[0] - q.haut[0], p[1] - q.haut[1]) < 16 * s) { etape(); geste = { type: 'rotation', cx: q.g.cx, cy: q.g.cy }; vue.setPointerCapture(e.pointerId); return; }
    }
    const k = toucheObjet(p);
    choisi = k;
    if (k >= 0) { etape(); geste = { type: 'deplacer', p0: p, x0: cal().x, y0: cal().y }; vue.setPointerCapture(e.pointerId); }
    dessiner();
  });
  vue.addEventListener('pointermove', (e) => {
    if (!geste) return;
    const p = versCadre(e), c = cal();
    if (geste.type === 'deplacer') { c.x = geste.x0 + (p[0] - geste.p0[0]) / W; c.y = geste.y0 + (p[1] - geste.p0[1]) / H; }
    else if (geste.type === 'taille') { const d = Math.hypot(p[0] - poignees().g.cx, p[1] - poignees().g.cy); c.h = Math.max(0.03, Math.min(1.5, geste.h0 * (d / geste.d0))); }
    else if (geste.type === 'rotation') {
      let a = (Math.atan2(p[1] - geste.cy, p[0] - geste.cx) * 180) / Math.PI + 90;
      if (!e.shiftKey) { const m = Math.round(a / 45) * 45; if (Math.abs(a - m) < 5) a = m; }
      c.rot = Math.round(normaliser(a));
    }
    dessiner();
  });
  const fin = () => { geste = null; };
  vue.addEventListener('pointerup', fin); vue.addEventListener('pointercancel', fin);

  const clavier = (e) => {
    if (e.target.closest?.('input')) return;
    const t = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && t === 'z' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); annulerEtape(); return; }
    if ((e.ctrlKey || e.metaKey) && (t === 'y' || (t === 'z' && e.shiftKey))) { e.preventDefault(); e.stopImmediatePropagation(); retablirEtape(); return; }
    if (choisi < 0) return;
    const pas = (e.shiftKey ? 10 : 1) / W;
    const fl = { arrowleft: [-pas, 0], arrowright: [pas, 0], arrowup: [0, -pas], arrowdown: [0, pas] }[t];
    if (fl) { e.preventDefault(); modifier({ x: cal().x + fl[0], y: cal().y + fl[1] }, true); }
    if (e.key === 'Delete') { e.preventDefault(); modifier({ cache: true }); }
  };
  addEventListener('keydown', clavier, true);

  /* ----- Une photo par objet ----- */
  async function separer() {
    if (objets.length < 2) { toast('Il n’y a qu’un objet sur cette photo.'); return; }
    const objet = depot.obtenirObjet(objetId);
    const place = 30 - objet.photos.length;
    if (place < objets.length) { toast(`Pas assez de place : ${objets.length} photos à créer, ${Math.max(0, place)} possibles (30 au maximum).`); return; }
    attente(true);
    try { await separerVraiment(objet); } finally { attente(false); }
  }
  function attente(oui) {
    dialogue.querySelectorAll('button').forEach((b) => { b.disabled = oui; });
    aide.textContent = oui ? 'Création des photos, une par objet…' : aide.textContent;
    if (!oui) dessiner();
  }
  async function separerVraiment(objet) {
    const enreg = await depot.lirePhoto(photoId);
    // Objets dans l'image d'origine (sans recadrage ni rotation) pour que chaque masque colle à la photo
    const brut = await preparerComposition(photoId, { ...r0, rot90: 0, redresser: 0, miroirH: false, miroirV: false, recadre: null, calques: null, lum: 0, contraste: 0, saturation: 0 }, 2048);
    if (!brut) return;
    const { decoupe } = brut;
    const nouvelles = [];
    for (const o of brut.objets) {
      const m = new OffscreenCanvas(decoupe.width, decoupe.height);
      const mc = m.getContext('2d');
      mc.drawImage(o.canvas, o.x, o.y);
      mc.globalCompositeOperation = 'source-in'; mc.fillStyle = '#fff'; mc.fillRect(0, 0, m.width, m.height);
      const vign = new OffscreenCanvas(400, 400);
      const vgc = vign.getContext('2d');
      vgc.fillStyle = '#fff'; vgc.fillRect(0, 0, 400, 400);
      const f = Math.min(360 / o.l, 360 / o.h);
      vgc.drawImage(o.canvas, (400 - o.l * f) / 2, (400 - o.h * f) / 2, o.l * f, o.h * f);
      nouvelles.push({
        id: uid(), objetId, cree: Date.now(), nom: `${enreg.nom || 'photo'} - objet ${nouvelles.length + 1}`,
        largeur: enreg.largeur, hauteur: enreg.hauteur, image: enreg.image,
        masque: await m.convertToBlob({ type: 'image/png' }),
        vignette: await vign.convertToBlob({ type: 'image/jpeg', quality: 0.8 }),
      });
    }
    await depot.ajouterPhotos(nouvelles);
    const ids = nouvelles.map((p) => p.id);
    const avant = { photos: objet.photos, couverture: objet.couverture, reglagesPhotos: objet.reglagesPhotos };
    const base = Object.fromEntries(Object.entries(objet.reglagesPhotos?.[photoId] || {}).filter(([k]) => !['final', 'calques', 'calquesV', 'recadre', 'rot90', 'redresser', 'miroirH', 'miroirV', 'loupe', 'loupes', 'dimL', 'dimH'].includes(k)));
    await historique.executer({
      libelle: `Une photo par objet (${ids.length})`,
      faire: () => {
        const o = depot.obtenirObjet(objetId);
        const pos = o.photos.indexOf(photoId) + 1;
        const photos = [...o.photos.slice(0, pos), ...ids, ...o.photos.slice(pos)];
        const reglagesPhotos = { ...(o.reglagesPhotos || {}) };
        for (const id of ids) reglagesPhotos[id] = { ...base, detoure: true, masqueV: Date.now(), cadre: base.cadre === 'objet' ? 'original' : (base.cadre || REGLAGES_DEFAUT.cadre) };
        return depot.majObjet(objetId, { photos, reglagesPhotos });
      },
      defaire: () => depot.majObjet(objetId, avant),
    });
    toast(`${ids.length} photos créées, une par objet.`, { libelle: 'Annuler', fn: () => historique.annuler() });
    fermerVraiment();
  }

  async function fermer(valider) {
    if (valider) {
      await modifierReglages(objetId, photoId, { calques: calques.map((c) => ({ ...c })), calquesV: r0.masqueV ?? 0, cadre }, 'Composer');
    }
    fermerVraiment();
  }
  function fermerVraiment() {
    removeEventListener('keydown', clavier, true);
    dialogue.close(); dialogue.remove();
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); fermer(false); });
  document.body.append(dialogue);
  dialogue.showModal();
  dessiner();
  addEventListener('resize', dessiner);
  dialogue.addEventListener('close', () => removeEventListener('resize', dessiner));
}
