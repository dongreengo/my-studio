/* Atelier : la zone centrale, toujours visible. Elle affiche l'objet ouvert, son parcours et ses photos.
   Photos : import (galerie, appareil photo, glisser-déposer, Ctrl+V), grand aperçu, bande de vignettes
   réorganisable (glisser sur PC, flèches partout), choix de la couverture, suppression annulable. */
import { h, differer } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import * as historique from '../noyau/historique.js';
import * as photos from '../photos/photos.js';
import { reglagesDe, urlRendu, estModifiee } from '../photos/rendu.js';
import { estEnCours } from '../detourage/actions.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { nouvelObjet } from './objets.js';
import { ouvrirSuivi } from './suivi.js';
import { ouvrirRotation } from '../rotation/rotation.js';
const ouvrirRotationCourante = () => { const o = etat.objetCourantId(); if (o) ouvrirRotation(o, etat.photoCouranteId()); };
import { montrer } from '../ui/mise-en-page.js';
import { ouvrirPriseDeVue, cameraDisponible } from '../photos/prisedevue.js';

/* Les étapes du parcours d'un objet. « pret » passe à true quand l'étape est codée. */
export const PARCOURS = [
  { id: 'photos', libelle: 'Photos', pret: true },
  { id: 'detourage', libelle: 'Détourage', pret: true, panneau: 'studio' },
  { id: 'retouches', libelle: 'Retouches', pret: true, panneau: 'studio' },
  { id: 'valeur', libelle: 'Mise en valeur', pret: true, panneau: 'studio' },
  { id: 'rotation', libelle: 'Rotation 360°', pret: true, rotation: true },
  { id: 'annonce', libelle: 'Annonce', pret: true, panneau: 'annonce' },
  { id: 'export', libelle: 'Export', pret: true, panneau: 'annonce' },
  { id: 'suivi', libelle: 'Suivi', pret: true, suivi: true },
];

/* Met une image dans <img> dès que son adresse est prête.
   Si la photo a des réglages (détourage, retouches…), on affiche le rendu, sinon l'original. */
function chargerImage(img, id, sorte, reglages) {
  const cle = `${id}|${JSON.stringify(reglages || '')}`;
  img.dataset.cle = cle;
  const url = reglages && (reglages.detoure || estModifiee(reglages))
    ? urlRendu(id, reglages, sorte === 'image' ? 1400 : 240)
    : photos.urlPhoto(id, sorte);
  url.then((u) => { if (u && img.dataset.cle === cle) { img.src = u; img.classList.remove('calcul'); } })
    .catch((e) => console.warn('[atelier] rendu impossible', e));
}

export function creerAtelier() {
  const zone = h('div', { class: 'atelier' });
  let empreinteGalerie = '';    // pour ne redessiner la galerie que si les photos ont changé
  let importEnCours = false;

  /* Champs de fichiers cachés : galerie (plusieurs) et appareil photo (téléphone). */
  const entreeGalerie = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { importer([...e.target.files]); e.target.value = ''; } });
  const entreeAppareil = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { importer([...e.target.files]); e.target.value = ''; } });

  const tete = h('header', { class: 'atelier-tete' });
  const parcours = h('ol', { class: 'parcours', 'aria-label': 'Parcours de l’objet' },
    ...PARCOURS.map((e, i) => h('li', { class: e.pret ? 'pret' : 'bientot' },
      (e.panneau || e.suivi || e.rotation)
        ? h('button', { type: 'button', class: 'etape-lien', onclick: () => (e.suivi ? ouvrirSuivi() : e.rotation ? ouvrirRotationCourante() : montrer(e.panneau)) }, h('span', { class: 'num' }, i + 1), e.libelle)
        : [h('span', { class: 'num' }, i + 1), e.libelle])));
  const scene = h('div', { class: 'scene' });
  const progression = h('div', { class: 'progression', hidden: true, role: 'status' });

  async function importer(fichiers) {
    const id = etat.objetCourantId();
    if (!id || !fichiers.length || importEnCours) return;
    importEnCours = true;
    progression.hidden = false;
    progression.textContent = 'Préparation des photos…';
    try {
      const r = await photos.ajouterFichiers(id, fichiers, {
        surProgression: (i, n) => { progression.textContent = `Préparation des photos… ${i + 1} / ${n}`; },
      });
      if (r.ajoutees) {
        const o = depot.obtenirObjet(id);
        etat.choisirPhoto(o.photos.at(-r.ajoutees)); // on montre la première des nouvelles
        dessinerGalerie(true);
        toast(r.ajoutees > 1 ? `${r.ajoutees} photos ajoutées` : 'Photo ajoutée', { libelle: 'Annuler', fn: () => historique.annuler() });
      }
      if (r.refusees.length) {
        const heic = r.refusees.some((f) => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name));
        toast(heic
          ? 'Les photos HEIC/HEIF (iPhone, certains Samsung) ne sont pas lues : règle l’appareil photo en JPEG (« Le plus compatible » sur iPhone, désactive « Photos HEIF » sur Samsung).'
          : `${r.refusees.length} fichier${r.refusees.length > 1 ? 's' : ''} ignoré${r.refusees.length > 1 ? 's' : ''} (ce n’est pas une image lisible).`);
      } else if (r.enTrop) {
        toast(`Maximum ${photos.MAX_PHOTOS} photos par objet : ${r.enTrop} ignorée${r.enTrop > 1 ? 's' : ''}.`);
      }
    } catch (e) {
      console.error(e);
      toast('Import impossible. Réessaie avec moins de photos à la fois.');
    } finally {
      importEnCours = false;
      progression.hidden = true;
    }
  }

  /* ---------- Glisser-déposer de fichiers (PC) et coller (Ctrl+V) ---------- */
  let compteurSurvol = 0;
  const contientFichiers = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  zone.addEventListener('dragenter', (e) => { if (!contientFichiers(e) || !etat.objetCourantId()) return; e.preventDefault(); compteurSurvol++; zone.classList.add('survol'); });
  zone.addEventListener('dragover', (e) => { if (contientFichiers(e) && etat.objetCourantId()) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  zone.addEventListener('dragleave', (e) => { if (!contientFichiers(e)) return; if (--compteurSurvol <= 0) { compteurSurvol = 0; zone.classList.remove('survol'); } });
  zone.addEventListener('drop', (e) => {
    if (!contientFichiers(e)) return;
    e.preventDefault(); compteurSurvol = 0; zone.classList.remove('survol');
    importer([...e.dataTransfer.files]);
  });
  addEventListener('paste', (e) => {
    if (e.target.closest?.('input, textarea, [contenteditable]')) return;
    const fichiers = [...(e.clipboardData?.files || [])].filter(photos.estImage);
    if (fichiers.length) { e.preventDefault(); importer(fichiers); }
  });

  /* Loupe : après « Loupe sur un défaut », le prochain toucher sur la grande photo choisit le point. */
  let choixLoupe = false;
  ecouter('loupe:choisir', () => { choixLoupe = true; zone.classList.add('choix-loupe'); });
  zone.addEventListener('click', (e) => {
    if (!choixLoupe) return;
    const img = e.target.closest('.apercu-img');
    if (!img || !img.naturalWidth) return;
    // Position dans l'image affichée (object-fit: contain laisse des bandes autour)
    const r = img.getBoundingClientRect();
    const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const l = img.naturalWidth * k, hh = img.naturalHeight * k;
    const x = (e.clientX - r.left - (r.width - l) / 2) / l, y = (e.clientY - r.top - (r.height - hh) / 2) / hh;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    choixLoupe = false; zone.classList.remove('choix-loupe');
    const o = etat.objetCourantId(), p = etat.photoCouranteId();
    const avant = reglagesDe(depot.obtenirObjet(o), p).loupe;
    photos.modifierReglages(o, p, { loupe: { x, y, z: avant?.z || 2.5 } }, 'Loupe sur un défaut');
  }, true);

  /* Prise de vue guidée (caméra en direct), ou appareil photo du téléphone si indisponible. */
  function prendrePhotos() {
    const id = etat.objetCourantId();
    if (!id) return;
    if (cameraDisponible()) ouvrirPriseDeVue(id, { surPhotos: importer, repli: () => entreeAppareil.click() });
    else entreeAppareil.click();
  }

  /* ---------- Dessin ---------- */
  function boutonsImport(grand) {
    return [
      h('button', { class: `btn principal${grand ? ' grand' : ''}`, type: 'button', onclick: () => entreeGalerie.click() },
        h('span', { html: icone('galerie', 20) }), 'Choisir des photos'),
      h('button', { class: `btn${grand ? ' grand' : ''}`, type: 'button', onclick: prendrePhotos },
        h('span', { html: icone('appareil', 20) }), 'Prise de vue guidée'),
    ];
  }

  function dessinerTete(o) {
    const st = depot.STATUTS[o.statut];
    tete.replaceChildren(
      h('h1', { class: o.titre ? '' : 'muet' }, o.titre || 'Sans titre'),
      h('span', { class: 'statut' }, h('span', { class: 'pastille', style: `background:${st.couleur}` }), st.libelle));
  }

  function dessinerGalerie(forcer = false) {
    const o = depot.obtenirObjet(etat.objetCourantId());
    if (!o) return;
    const photoSel = etat.photoCouranteId();
    const empreinte = `${o.id}|${o.photos.join()}|${o.couverture}|${photoSel}|${JSON.stringify(o.reglagesPhotos)}|${estEnCours(photoSel)}`;
    if (!forcer && empreinte === empreinteGalerie) return;
    empreinteGalerie = empreinte;

    if (!o.photos.length) {
      scene.replaceChildren(h('div', { class: 'depot-photos' },
        h('span', { html: icone('photo', 44) }),
        h('strong', {}, 'Ajoute les photos de ton objet'),
        h('span', { class: 'muet seul-pc' }, 'Glisse-les ici, colle-les (Ctrl+V) ou choisis-les.'),
        h('span', { class: 'muet seul-mobile' }, 'Depuis ta galerie ou directement avec l’appareil photo.'),
        h('div', { class: 'rangee centre-h' }, ...boutonsImport(true))));
      return;
    }

    const couverture = photos.idCouverture(o);
    const index = o.photos.indexOf(photoSel);
    const reglages = reglagesDe(o, photoSel);
    const ancienne = scene.querySelector('.apercu-img');
    // On garde l'image affichée pendant le calcul du nouveau rendu (pas de clignotement).
    const grande = h('img', { class: 'apercu-img calcul', alt: `Photo ${index + 1} sur ${o.photos.length}`, 'data-photo': photoSel, draggable: 'false',
      src: ancienne?.dataset.photo === photoSel ? ancienne.src : null });
    chargerImage(grande, photoSel, 'image', reglages);
    const original = h('img', { class: 'apercu-img original', alt: 'Photo d’origine', 'data-photo': photoSel, draggable: 'false', hidden: true });
    const modifiee = reglages.detoure || estModifiee(reglages);
    // Maintenir appuyé : l'original s'affiche par-dessus. Le pointeur est « capturé » pour que
    // l'image qui apparaît sous le doigt ne fasse pas relâcher le bouton.
    if (modifiee) chargerImage(original, photoSel, 'image');   // préchargé : affichage instantané
    const montrerOriginal = (oui) => { original.hidden = !oui; btAvant?.classList.toggle('actif', oui); };
    const btAvant = modifiee && h('button', { class: 'btn sur-photo avant-apres', type: 'button', title: 'Maintiens appuyé pour voir l’original',
      onpointerdown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); montrerOriginal(true); },
      onpointerup: () => montrerOriginal(false), onpointercancel: () => montrerOriginal(false), onlostpointercapture: () => montrerOriginal(false),
      oncontextmenu: (e) => e.preventDefault(),
      onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); montrerOriginal(true); } },
      onkeyup: () => montrerOriginal(false), onblur: () => montrerOriginal(false),
    }, h('span', { html: icone('oeil', 18) }), 'Original');
    const calcul = estEnCours(photoSel) && h('div', { class: 'calcul-detourage', role: 'status' }, h('span', { class: 'rond' }), h('span', { class: 'texte' }, 'Détourage…'));

    const outils = h('div', { class: 'apercu-outils' },
      h('button', { class: 'btn-ico sur-photo', type: 'button', 'aria-label': 'Déplacer vers la gauche', title: 'Déplacer vers la gauche', disabled: index === 0,
        html: icone('gauche'), onclick: () => photos.deplacerPhoto(o.id, photoSel, index - 1) }),
      h('button', { class: `btn sur-photo${photoSel === couverture ? ' actif' : ''}`, type: 'button', 'aria-pressed': String(photoSel === couverture),
        onclick: () => photos.definirCouverture(o.id, photoSel) },
      h('span', { html: icone(photoSel === couverture ? 'etoilePleine' : 'etoile', 18) }), photoSel === couverture ? 'Couverture' : 'Mettre en couverture'),
      h('button', { class: 'btn-ico sur-photo', type: 'button', 'aria-label': 'Déplacer vers la droite', title: 'Déplacer vers la droite', disabled: index === o.photos.length - 1,
        html: icone('droite'), onclick: () => photos.deplacerPhoto(o.id, photoSel, index + 1) }),
      h('button', { class: 'btn-ico sur-photo danger', type: 'button', 'aria-label': 'Supprimer la photo', title: 'Supprimer la photo',
        html: icone('corbeille'), onclick: async () => {
          await photos.supprimerPhoto(o.id, photoSel);
          toast('Photo supprimée', { libelle: 'Annuler', fn: () => historique.annuler() });
        } }),
    );

    const bande = h('ol', { class: 'bande', 'aria-label': 'Photos de l’objet' },
      ...o.photos.map((id, i) => {
        const img = h('img', { alt: '', 'data-photo': id, draggable: 'false' });
        chargerImage(img, id, 'vignette', reglagesDe(o, id));
        const li = h('li', { draggable: 'true', 'data-id': id },
          h('button', { type: 'button', class: 'vignette-photo', 'aria-current': id === photoSel ? 'true' : null,
            'aria-label': `Photo ${i + 1}${id === couverture ? ' (couverture)' : ''}`, onclick: () => etat.choisirPhoto(id) },
          img,
          id === couverture && h('span', { class: 'badge-couv', html: icone('etoilePleine', 14), title: 'Couverture' }),
          h('span', { class: 'num-photo' }, i + 1)));
        installerGlisser(li, o.id);
        return li;
      }),
      h('li', { class: 'ajout' },
        h('button', { type: 'button', class: 'vignette-ajout', 'aria-label': 'Ajouter des photos', title: 'Ajouter des photos', onclick: () => entreeGalerie.click() },
          h('span', { html: icone('plus', 26) })),
        h('button', { type: 'button', class: 'vignette-ajout', 'aria-label': 'Prise de vue guidée', title: 'Prise de vue guidée', onclick: prendrePhotos },
          h('span', { html: icone('appareil', 26) }))),
    );

    scene.replaceChildren(
      h('figure', { class: `apercu${reglages.detoure ? ' detouree' : ''}` }, grande, original, btAvant, calcul, outils),
      h('div', { class: 'bande-tete' },
        h('span', { class: 'muet petit' }, `${o.photos.length} photo${o.photos.length > 1 ? 's' : ''}`),
        h('span', { class: 'muet petit seul-pc' }, 'Glisse les vignettes pour changer l’ordre')),
      bande);
    bande.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /* Réorganisation par glisser-déposer des vignettes (souris). Au doigt : flèches de l'aperçu. */
  let glisse = null;
  function installerGlisser(li, objetId) {
    li.addEventListener('dragstart', (e) => {
      glisse = li.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/x-photo', glisse);
      li.classList.add('glisse');
    });
    li.addEventListener('dragend', () => {
      glisse = null; li.classList.remove('glisse');
      document.querySelectorAll('.bande .cible').forEach((x) => x.classList.remove('cible', 'avant', 'apres'));
    });
    li.addEventListener('dragover', (e) => {
      if (!glisse || glisse === li.dataset.id) return;
      e.preventDefault();
      const r = li.getBoundingClientRect();
      const avant = e.clientX < r.left + r.width / 2;
      li.classList.add('cible'); li.classList.toggle('avant', avant); li.classList.toggle('apres', !avant);
    });
    li.addEventListener('dragleave', () => li.classList.remove('cible', 'avant', 'apres'));
    li.addEventListener('drop', (e) => {
      if (!glisse) return;
      e.preventDefault(); e.stopPropagation();
      const o = depot.obtenirObjet(objetId);
      const sansGlisse = o.photos.filter((x) => x !== glisse);
      let pos = sansGlisse.indexOf(li.dataset.id);
      if (li.classList.contains('apres')) pos++;
      photos.deplacerPhoto(objetId, glisse, pos);
    });
  }

  function dessiner() {
    const id = etat.objetCourantId();
    const o = id ? depot.obtenirObjet(id) : null;
    empreinteGalerie = '';
    if (!o) {
      zone.replaceChildren(h('div', { class: 'accueil' },
        h('h1', {}, 'My Studio'),
        h('p', { class: 'muet' }, 'Des photos de tes objets aux annonces prêtes à publier.'),
        h('button', { class: 'btn principal grand', type: 'button', onclick: nouvelObjet },
          h('span', { html: icone('plus', 22) }), 'Nouvel objet')));
      return;
    }
    dessinerTete(o);
    dessinerGalerie(true);
    zone.replaceChildren(tete, parcours, scene, progression, entreeGalerie, entreeAppareil,
      h('div', { class: 'voile-depot', 'aria-hidden': 'true' }, h('span', { html: icone('envoyer', 32) }), 'Lâche tes photos ici'));
  }

  ecouter('selection:change', dessiner);
  ecouter('photo:change', () => dessinerGalerie());
  ecouter('detourage:etat', (e) => {
    if (e.photoId !== etat.photoCouranteId()) return;
    const t = scene.querySelector('.calcul-detourage .texte');
    if (t && e.enCours) t.textContent = e.texte; else dessinerGalerie();
  });
  ecouter('objets:change', ({ id, tout } = {}) => {
    if (tout) return dessiner();
    if (id !== etat.objetCourantId()) return;
    const o = depot.obtenirObjet(id);
    if (!o) return dessiner();
    dessinerTete(o);
    galerieDifferee(); // les curseurs envoient beaucoup de changements : on regroupe
  });
  const galerieDifferee = differer(() => dessinerGalerie(), 90);
  dessiner();
  return zone;
}
