/* Panneau « Studio photo » : détourage, fond, ombre, format, retouches de la photo sélectionnée.
   Tout est non destructif et annulable ; « Appliquer à toutes » fait le traitement par lot. */
import { h } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import * as photos from '../photos/photos.js';
import { REGLAGES_DEFAUT, CADRES, COULEURS_FOND, reglagesDe, reglagesAuto } from '../photos/rendu.js';
import * as detourage from '../detourage/actions.js';
import { modeleDejaTelecharge } from '../detourage/moteur.js';
import { ouvrirEditeur, pngTransparent } from '../detourage/editeur.js';
import { telecharger, nomFichier } from '../export/export.js';
import { BADGES, COULEURS_BADGE, collage } from '../photos/habillage.js';
import { rendre } from '../photos/rendu.js';
import { emettre } from '../noyau/bus.js';
import { ouvrirRotation } from '../rotation/rotation.js';
import { ouvrirRecadrage } from '../photos/recadrage.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';

export const panneauStudio = {
  id: 'studio',
  titre: 'Studio photo',
  titreCourt: 'Studio',
  icone: 'baguette',
  zone: 'droite',
  monter(corps) {
    const ids = () => ({ o: etat.objetCourantId(), p: etat.photoCouranteId() });
    const regler = (champs, libelle, fusion) => { const { o, p } = ids(); if (o && p) photos.modifierReglages(o, p, champs, libelle, fusion); };

    /* ----- Détourage ----- */
    const etatDetourage = h('div', { class: 'etat-calcul', hidden: true },
      h('span', { class: 'texte' }), h('progress', { max: 1, value: 0 }));
    const btDetourer = h('button', { class: 'btn principal large', type: 'button', onclick: async () => {
      const { o, p } = ids(); if (!o || !p) return;
      if (!(await modeleDejaTelecharge())) toast('Premier détourage : téléchargement du modèle (46 Mo, une seule fois).');
      try { await detourage.detourerPhoto(o, p); } catch (e) { console.error(e); toast(`Détourage impossible : ${e.message}`); }
    } }, h('span', { html: icone('baguette', 18) }), 'Enlever le fond');
    const btRemettre = h('button', { class: 'btn large', type: 'button', onclick: () => { const { o, p } = ids(); detourage.remettreFond(o, p); } },
      'Remettre le fond d’origine');
    const btToutes = h('button', { class: 'btn large', type: 'button', onclick: async () => {
      const { o } = ids(); if (!o) return;
      btToutes.disabled = true;
      try {
        const n = await detourage.detourerToutes(o, (i, total) => { btToutes.textContent = `Détourage ${i + 1} / ${total}…`; });
        toast(`${n} photo${n > 1 ? 's' : ''} détourée${n > 1 ? 's' : ''}`);
      } catch (e) { console.error(e); toast(`Détourage impossible : ${e.message}`); }
      finally { btToutes.disabled = false; btToutes.textContent = 'Enlever le fond de toutes les photos'; }
    } }, 'Enlever le fond de toutes les photos');

    /* ----- Retouche manuelle du détourage, copier l'objet ----- */
    const btMain = h('button', { class: 'btn large', type: 'button', onclick: () => { const { o, p } = ids(); if (o && p) ouvrirEditeur(o, p); } },
      h('span', { html: icone('pinceau', 18) }), 'Corriger à la main (pinceau, lasso…)');
    const btRefaire = h('button', { class: 'btn large', type: 'button', onclick: async () => {
      const { o, p } = ids(); if (!o || !p) return;
      try { await detourage.refaireAuto(o, p); toast('Détourage automatique refait', { libelle: 'Annuler', fn: () => import('../noyau/historique.js').then((m) => m.annuler()) }); }
      catch (e) { console.error(e); toast(`Détourage impossible : ${e.message}`); }
    } }, h('span', { html: icone('baguette', 18) }), 'Refaire le détourage auto');
    const pngObjet = async () => { const { o, p } = ids(); return pngTransparent(depot.obtenirObjet(o), p); };
    const btCopier = h('button', { class: 'btn', type: 'button', onclick: async () => {
      try {
        // On passe une promesse au presse-papiers : Safari et Chrome acceptent ainsi un calcul un peu long
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngObjet() })]);
        toast('Objet copié : colle-le (Ctrl+V) où tu veux');
      } catch (e) { console.warn(e); toast('Copie d’image impossible ici : utilise « PNG transparent ».'); }
    } }, h('span', { html: icone('copier', 18) }), 'Copier l’objet');
    const btPng = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const { o } = ids();
      await telecharger(await pngObjet(), `${nomFichier(depot.obtenirObjet(o)?.titre)}-detoure.png`);
    } }, h('span', { html: icone('telecharger', 18) }), 'PNG transparent');
    const ligneObjet = h('div', { class: 'rangee' }, btCopier, btPng);

    /* ----- Fond et ombre (photo détourée) ----- */
    const pastilles = h('div', { class: 'couleurs', role: 'radiogroup', 'aria-label': 'Couleur du fond' },
      ...COULEURS_FOND.map((c) => h('button', { type: 'button', role: 'radio', class: 'couleur', style: `--c:${c}`, 'data-couleur': c, 'aria-label': c === '#ffffff' ? 'Blanc pur' : `Couleur ${c}`,
        onclick: () => regler({ fond: c }, 'Couleur du fond') })),
      h('label', { class: 'couleur perso', title: 'Autre couleur' },
        h('input', { type: 'color', 'aria-label': 'Autre couleur', oninput: (e) => regler({ fond: e.target.value }, 'Couleur du fond', 'fond') })));

    function curseur(cle, libelle, min, max, pas = 1, format = (v) => v) {
      const valeur = h('output', {});
      const entree = h('input', { type: 'range', min, max, step: pas, 'aria-label': libelle,
        oninput: (e) => { const v = Number(e.target.value); valeur.textContent = format(v); regler({ [cle]: v }, libelle, cle); },
        ondblclick: () => regler({ [cle]: REGLAGES_DEFAUT[cle] }, libelle) });
      const bloc = h('label', { class: 'curseur' }, h('span', { class: 'etiquette' }, libelle, valeur), entree);
      bloc.maj = (r) => { if (document.activeElement !== entree) entree.value = r[cle]; valeur.textContent = format(r[cle]); };
      return bloc;
    }
    const pct = (v) => `${Math.round(v * 100)} %`;
    const signe = (v) => (v > 0 ? `+${v}` : `${v}`);
    const cOmbre = curseur('ombre', 'Ombre', 0, 1, 0.05, pct);
    const cMarge = curseur('marge', 'Marge autour', 0, 0.3, 0.01, pct);
    const cZoom = curseur('zoom', 'Zoom', 1, 3, 0.05, (v) => `×${v.toFixed(2).replace('.', ',')}`);
    const cX = curseur('decalX', 'Décalage horizontal', -1, 1, 0.05, (v) => signe(Math.round(v * 100)));
    const cY = curseur('decalY', 'Décalage vertical', -1, 1, 0.05, (v) => signe(Math.round(v * 100)));
    const retouches = [
      curseur('lum', 'Luminosité', -100, 100, 1, signe),
      curseur('contraste', 'Contraste', -100, 100, 1, signe),
      curseur('saturation', 'Saturation', -100, 100, 1, signe),
      curseur('temperature', 'Température', -100, 100, 1, signe),
      curseur('nettete', 'Netteté', 0, 100, 1, (v) => v),
      curseur('ombres', 'Ombres', -100, 100, 1, signe),
      curseur('hautesLumieres', 'Hautes lumières', -100, 100, 1, signe),
      curseur('vibrance', 'Vibrance', -100, 100, 1, signe),
      curseur('vignette', 'Vignette', -100, 100, 1, signe),
    ];

    const cadres = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Format' },
      ...Object.entries(CADRES).map(([k, c]) => h('button', { type: 'button', role: 'radio', 'data-cadre': k, title: c.libelle,
        onclick: () => regler({ cadre: k }, `Format ${c.libelle}`) }, k === 'original' ? 'Original' : k)));

    /* ----- Mise en valeur : badge, cotes, loupe, filigrane, collage ----- */
    const champBadge = h('input', { class: 'champ', type: 'text', placeholder: 'Texte du badge', 'aria-label': 'Texte du badge', maxlength: 24,
      oninput: (e) => regler({ badge: e.target.value }, 'Badge', 'badge') });
    const pucesBadge = h('div', { class: 'puces enroule' }, ...BADGES.map((b) => h('button', { type: 'button', class: 'puce', 'data-badge': b,
      onclick: () => { const r = reglagesDe(depot.obtenirObjet(ids().o), ids().p); regler({ badge: r.badge === b ? '' : b }, 'Badge'); } }, b)));
    const posBadge = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Position du badge' },
      ...[['hg', '↖'], ['hd', '↗'], ['bg', '↙'], ['bd', '↘']].map(([k, f]) => h('button', { type: 'button', role: 'radio', 'data-pos': k, title: 'Position',
        onclick: () => regler({ badgePos: k }, 'Position du badge') }, f)));
    const couleursBadge = h('div', { class: 'couleurs', role: 'radiogroup', 'aria-label': 'Couleur du badge' },
      ...COULEURS_BADGE.map((c) => h('button', { type: 'button', role: 'radio', class: 'couleur', style: `--c:${c}`, 'data-badgecouleur': c, 'aria-label': `Couleur ${c}`,
        onclick: () => regler({ badgeCouleur: c }, 'Couleur du badge') })));
    const champDim = (cle, lib, ph) => h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, lib),
      h('input', { class: 'champ', type: 'text', placeholder: ph, 'data-dim': cle, oninput: (e) => regler({ [cle]: e.target.value }, lib, cle) }));
    const btLoupe = h('button', { class: 'btn', type: 'button', onclick: () => {
      emettre('loupe:choisir', true);
      toast('Touche le défaut sur la grande photo');
    } }, h('span', { html: icone('recherche', 18) }), 'Loupe sur un défaut');
    const btSansLoupe = h('button', { class: 'btn', type: 'button', onclick: () => regler({ loupe: null }, 'Retirer la loupe') }, 'Retirer la loupe');
    const cLoupe = h('label', { class: 'curseur' }, h('span', { class: 'etiquette' }, 'Grossissement', h('output')),
      h('input', { type: 'range', min: 1.5, max: 5, step: 0.1, 'aria-label': 'Grossissement',
        oninput: (e) => { const r = reglagesDe(depot.obtenirObjet(ids().o), ids().p); if (r.loupe) regler({ loupe: { ...r.loupe, z: Number(e.target.value) } }, 'Grossissement', 'loupez'); } }));
    const champFiligrane = h('input', { class: 'champ', type: 'text', placeholder: 'Ex. : @mon-vinted', 'aria-label': 'Filigrane', maxlength: 40,
      oninput: (e) => regler({ filigrane: e.target.value }, 'Filigrane', 'filigrane') });
    const btCollage = h('button', { class: 'btn large', type: 'button', onclick: async () => {
      const { o } = ids(); const obj = depot.obtenirObjet(o);
      if (!obj || obj.photos.length < 2) { toast('Il faut au moins 2 photos.'); return; }
      btCollage.disabled = true;
      try {
        const images = [];
        for (const pid of obj.photos.slice(0, 4)) images.push(await rendre(pid, { ...reglagesDe(obj, pid), badge: '', filigrane: '', loupe: null, dimL: '', dimH: '' }, { tailleMax: 1200 }));
        const blob = await collage(images).convertToBlob({ type: 'image/jpeg', quality: 0.9 });
        const r = await photos.ajouterFichiers(o, [new File([blob], 'collage.jpg', { type: 'image/jpeg' })]);
        toast(r.ajoutees ? `Collage de ${images.length} photos ajouté à la fin` : 'Collage impossible (30 photos maximum).');
      } finally { btCollage.disabled = false; }
    } }, 'Créer un collage des 4 premières photos');
    const secValeur = h('details', { class: 'pli section-studio' },
      h('summary', {}, 'Mise en valeur'),
      h('div', { class: 'formulaire' },
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Badge'), pucesBadge, champBadge, h('div', { class: 'rangee' }, posBadge, couleursBadge)),
        h('div', { class: 'grille-prix' }, champDim('dimL', 'Largeur', '40 cm'), champDim('dimH', 'Hauteur', '30 cm')),
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Défaut'), h('div', { class: 'rangee' }, btLoupe, btSansLoupe), cLoupe),
        h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Filigrane (bas à droite)'), champFiligrane),
        btCollage,
        h('button', { class: 'btn large', type: 'button', onclick: () => { const { o, p } = ids(); if (o) ouvrirRotation(o, p); } },
          h('span', { html: icone('rotation', 18) }), 'Rotation 360° (vidéo, GIF)')));

    const secFond = h('section', { class: 'section-studio' }, h('h3', {}, 'Fond et ombre'), pastilles, cOmbre, cMarge);
    const secRecadrage = h('div', { class: 'groupe' }, cZoom, cX, cY);
    const vide = h('p', { class: 'vide-msg' }, 'Ajoute une photo pour la retoucher.');
    const contenu = h('div', { class: 'studio' },
      h('section', { class: 'section-studio' }, h('h3', {}, 'Détourage'), etatDetourage, btDetourer, btMain, btRefaire, btRemettre, ligneObjet, btToutes),
      secFond,
      secValeur,
      h('section', { class: 'section-studio' }, h('h3', {}, 'Format'),
        h('button', { class: 'btn large', type: 'button', onclick: () => { const { o, p } = ids(); if (o && p) ouvrirRecadrage(o, p); } },
          h('span', { html: icone('recadrer', 18) }), 'Recadrer, tourner, redresser…'),
        cadres, secRecadrage),
      h('section', { class: 'section-studio' },
        h('div', { class: 'titre-section' }, h('h3', {}, 'Retouches'),
          h('button', { class: 'btn petit', type: 'button', onclick: async () => {
            const { o, p } = ids(); if (!o || !p) return;
            const r = await reglagesAuto(p, reglagesDe(depot.obtenirObjet(o), p));
            photos.modifierReglages(o, p, r, 'Retouches automatiques');
          } }, h('span', { html: icone('baguette', 16) }), 'Auto')),
        ...retouches,
        h('button', { class: 'btn petit', type: 'button', onclick: () => regler(
          Object.fromEntries(['lum', 'contraste', 'saturation', 'temperature', 'nettete', 'ombres', 'hautesLumieres', 'vibrance', 'vignette'].map((k) => [k, 0])), 'Annuler les retouches') }, 'Remettre à zéro')),
      h('button', { class: 'btn large', type: 'button', onclick: async () => {
        const { o, p } = ids(); if (!o || !p) return;
        const obj = depot.obtenirObjet(o);
        const avecMasque = new Set();
        for (const id of obj.photos) if ((await depot.lirePhoto(id))?.masque) avecMasque.add(id);
        await photos.appliquerATous(o, p, avecMasque);
        const sans = obj.photos.length - avecMasque.size;
        toast(reglagesDe(obj, p).detoure && sans > 0
          ? `Réglages appliqués. ${sans} photo${sans > 1 ? 's' : ''} pas encore détourée${sans > 1 ? 's' : ''} : utilise « Enlever le fond de toutes les photos ».`
          : 'Réglages appliqués à toutes les photos');
      } }, 'Appliquer ces réglages à toutes les photos'),
    );
    corps.append(vide, contenu);

    function remplir() {
      const { o: oid, p } = ids();
      const o = oid ? depot.obtenirObjet(oid) : null;
      contenu.hidden = !p; vide.hidden = !!p;
      if (!p) return;
      const r = reglagesDe(o, p);
      const calcul = detourage.estEnCours(p);
      btDetourer.hidden = r.detoure; btDetourer.disabled = calcul;
      btRemettre.hidden = !r.detoure;
      ligneObjet.hidden = !r.detoure;
      btRefaire.hidden = !r.detoure; btRefaire.disabled = calcul;
      btMain.disabled = calcul;
      btToutes.hidden = o.photos.length < 2;
      secFond.hidden = !r.detoure;
      secRecadrage.hidden = r.detoure;
      pastilles.querySelectorAll('[data-couleur]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.couleur === r.fond)));
      cadres.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.cadre === r.cadre)));
      for (const c of [cOmbre, cMarge, cZoom, cX, cY, ...retouches]) c.maj(r);
      // Mise en valeur (sans écraser une saisie en cours)
      if (document.activeElement !== champBadge) champBadge.value = r.badge;
      if (document.activeElement !== champFiligrane) champFiligrane.value = r.filigrane;
      secValeur.querySelectorAll('[data-dim]').forEach((el) => { if (document.activeElement !== el) el.value = r[el.dataset.dim]; });
      pucesBadge.querySelectorAll('[data-badge]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.badge === r.badge)));
      posBadge.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.pos === r.badgePos)));
      couleursBadge.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.badgecouleur === r.badgeCouleur)));
      btSansLoupe.hidden = !r.loupe; cLoupe.hidden = !r.loupe;
      if (r.loupe) { cLoupe.querySelector('input').value = r.loupe.z || 2.5; cLoupe.querySelector('output').textContent = `×${(r.loupe.z || 2.5).toFixed(1).replace('.', ',')}`; }
      btCollage.hidden = o.photos.length < 2;
    }

    ecouter('detourage:etat', (e) => {
      if (e.photoId !== etat.photoCouranteId()) return;
      etatDetourage.hidden = !e.enCours;
      if (e.enCours) { etatDetourage.querySelector('.texte').textContent = e.texte; etatDetourage.querySelector('progress').value = e.avance || 0; }
      btDetourer.disabled = !!e.enCours;
    });
    ecouter('selection:change', remplir);
    ecouter('photo:change', () => { etatDetourage.hidden = !detourage.estEnCours(etat.photoCouranteId()); remplir(); });
    ecouter('objets:change', ({ id, tout } = {}) => { if (tout || id === etat.objetCourantId()) remplir(); });
    remplir();
  },
};
