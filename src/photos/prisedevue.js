/* Prise de vue guidée, en plein écran avec la caméra :
   - la liste des vues conseillées pour ce type d'objet (face, dos, étiquette, défauts…),
   - un cadre « fantôme » : la photo précédente en transparence, pour garder le même cadrage,
   - une grille des tiers et un niveau (le téléphone est-il droit ?),
   - on enchaîne les photos ; « Terminer » les ajoute toutes à l'objet.
   Si la caméra n'est pas accessible, on revient à l'appareil photo du téléphone. */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import { TYPES, deviner } from '../annonce/modeles.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';

export const cameraDisponible = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

/* surPhotos(fichiers) : reçoit les photos prises (File[]). */
export async function ouvrirPriseDeVue(objetId, { surPhotos, repli }) {
  const objet = depot.obtenirObjet(objetId);
  const vues = TYPES[deviner(objet?.typeObjet || '')].vues;
  let flux;
  try {
    flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch (e) {
    console.warn('[prise de vue] caméra refusée', e);
    if (repli) { toast('Caméra indisponible ici : j’ouvre l’appareil photo.'); repli(); }
    else toast('Caméra indisponible ou refusée.');
    return;
  }

  const video = h('video', { class: 'pdv-video', autoplay: true, playsinline: true, muted: true });
  video.srcObject = flux;
  const fantome = h('img', { class: 'pdv-fantome', alt: '', hidden: true });
  const grille = h('div', { class: 'pdv-grille', 'aria-hidden': 'true' });
  const niveau = h('div', { class: 'pdv-niveau', 'aria-hidden': 'true', hidden: true }, h('span'));
  const flash = h('div', { class: 'pdv-flash' });
  const consigne = h('div', { class: 'pdv-consigne' });
  const prises = [];          // { fichier, url, vue }
  let indexVue = 0;

  const listeVues = h('ol', { class: 'pdv-vues' });
  const miniatures = h('div', { class: 'pdv-miniatures' });
  const btFantome = h('button', { class: 'btn-ico', type: 'button', title: 'Cadre fantôme (photo précédente en transparence)', 'aria-pressed': 'true', html: icone('oeil'),
    onclick: () => { const on = btFantome.getAttribute('aria-pressed') !== 'true'; btFantome.setAttribute('aria-pressed', String(on)); majFantome(); } });
  const btGrille = h('button', { class: 'btn-ico', type: 'button', title: 'Grille', 'aria-pressed': 'true', html: icone('grille'),
    onclick: () => { const on = btGrille.getAttribute('aria-pressed') !== 'true'; btGrille.setAttribute('aria-pressed', String(on)); grille.hidden = !on; } });
  const btDeclencher = h('button', { class: 'pdv-declencheur', type: 'button', 'aria-label': 'Prendre la photo', onclick: () => declencher() });
  const btTerminer = h('button', { class: 'btn principal', type: 'button', onclick: () => fermer(true) }, h('span', { html: icone('ok', 18) }), 'Terminer');

  const dialogue = h('dialog', { class: 'pdv', 'aria-label': 'Prise de vue guidée' },
    h('div', { class: 'pdv-scene' }, video, fantome, grille, niveau, flash, consigne),
    h('header', { class: 'pdv-tete' },
      h('button', { class: 'btn', type: 'button', onclick: () => fermer(false) }, 'Annuler'),
      h('div', { class: 'rangee' }, btGrille, btFantome),
      btTerminer),
    h('footer', { class: 'pdv-bas' }, listeVues, h('div', { class: 'pdv-commandes' }, miniatures, btDeclencher, h('span', { class: 'pdv-compte' }))));

  function majVues() {
    listeVues.replaceChildren(...vues.map((v, i) => h('li', {}, h('button', { type: 'button',
      class: `${i === indexVue ? 'actif' : ''} ${prises.some((p) => p.vue === i) ? 'fait' : ''}`,
      onclick: () => { indexVue = i; majVues(); } }, prises.some((p) => p.vue === i) ? '✓ ' : '', v))),
    h('li', {}, h('button', { type: 'button', class: indexVue >= vues.length ? 'actif' : '', onclick: () => { indexVue = vues.length; majVues(); } }, '+ Autre')));
    consigne.textContent = indexVue < vues.length ? `${indexVue + 1}/${vues.length} · ${vues[indexVue]}` : 'Photo libre';
    listeVues.querySelector('.actif')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    dialogue.querySelector('.pdv-compte').textContent = prises.length ? `${prises.length} photo${prises.length > 1 ? 's' : ''}` : '';
    btTerminer.disabled = !prises.length;
  }
  function majFantome() {
    const derniere = prises.at(-1);
    fantome.hidden = !(derniere && btFantome.getAttribute('aria-pressed') === 'true');
    if (derniere) fantome.src = derniere.url;
  }

  async function declencher() {
    if (!video.videoWidth) return;
    btDeclencher.disabled = true;
    try {
      let blob = null;
      // Photo en pleine qualité quand le navigateur le permet (ImageCapture), sinon image de la vidéo
      const piste = flux.getVideoTracks()[0];
      if ('ImageCapture' in window) {
        try { blob = await new window.ImageCapture(piste).takePhoto(); } catch { blob = null; }
      }
      if (!blob) {
        const c = new OffscreenCanvas(video.videoWidth, video.videoHeight);
        c.getContext('2d').drawImage(video, 0, 0);
        blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
      }
      flash.classList.remove('actif'); void flash.offsetWidth; flash.classList.add('actif');
      navigator.vibrate?.(30);
      const nom = `${indexVue < vues.length ? vues[indexVue] : 'photo'}-${prises.length + 1}.jpg`.replace(/[^\w.-]+/g, '-');
      const fichier = new File([blob], nom, { type: blob.type || 'image/jpeg' });
      const url = URL.createObjectURL(fichier);
      prises.push({ fichier, url, vue: indexVue });
      miniatures.replaceChildren(...prises.slice(-3).map((p) => h('img', { src: p.url, alt: '' })));
      // vue suivante pas encore faite
      const suivante = vues.findIndex((_, i) => i > indexVue && !prises.some((p) => p.vue === i));
      indexVue = suivante >= 0 ? suivante : vues.length;
      majVues(); majFantome();
    } finally { btDeclencher.disabled = false; }
  }

  /* Niveau : inclinaison gauche/droite du téléphone (si le capteur est disponible). */
  const surOrientation = (e) => {
    if (e.gamma == null) return;
    const angle = screen.orientation?.angle || 0;
    const inclinaison = angle % 180 === 0 ? e.gamma : e.beta;
    niveau.hidden = false;
    niveau.firstChild.style.transform = `rotate(${-inclinaison}deg)`;
    niveau.classList.toggle('droit', Math.abs(inclinaison) < 1.5);
  };
  addEventListener('deviceorientation', surOrientation);

  const clavier = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); declencher(); } };
  dialogue.addEventListener('keydown', clavier);

  function fermer(garder) {
    if (!garder && prises.length && !confirm(`Abandonner les ${prises.length} photo(s) prise(s) ?`)) return;
    flux.getTracks().forEach((t) => t.stop());
    removeEventListener('deviceorientation', surOrientation);
    dialogue.close(); dialogue.remove();
    if (garder && prises.length) surPhotos(prises.map((p) => p.fichier));
    setTimeout(() => prises.forEach((p) => URL.revokeObjectURL(p.url)), 5000);
  }
  dialogue.addEventListener('cancel', (e) => { e.preventDefault(); fermer(false); });

  document.body.append(dialogue);
  dialogue.showModal();
  majVues();
  btDeclencher.focus();
}
