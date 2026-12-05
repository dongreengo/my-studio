/* Point d'entrée de My Studio : démarre les données, le thème, puis construit l'écran. */
import { APP } from './config.js';
import { h, $ } from './noyau/utils.js';
import { ecouter } from './noyau/bus.js';
import * as depot from './noyau/depot.js';
import * as etat from './noyau/etat.js';
import * as historique from './noyau/historique.js';
import * as theme from './ui/theme.js';
import * as miseEnPage from './ui/mise-en-page.js';
import { icone } from './ui/icones.js';
import { toast } from './ui/toast.js';
import { panneauObjets } from './panneaux/objets.js';
import { panneauFiche } from './panneaux/fiche.js';
import { panneauStudio } from './panneaux/studio.js';
import { panneauAnnonce } from './panneaux/annonce.js';
import { creerAtelier } from './panneaux/atelier.js';
import { ouvrirReglages } from './panneaux/reglages.js';
import { ouvrirSuivi } from './panneaux/suivi.js';
import { nouvelObjet } from './panneaux/objets.js';
import { ajouterFichiers } from './photos/photos.js';
import { android, prendrePhotosRecues } from './ui/android.js';

/* Barre du haut : nom, état de la sauvegarde, annuler/rétablir, thème, réglages. */
function creerBarre() {
  const btAnnuler = h('button', { class: 'btn-ico', type: 'button', disabled: true, 'aria-label': 'Annuler', title: 'Annuler (Ctrl+Z)', html: icone('annuler'), onclick: () => faireAnnuler() });
  const btRetablir = h('button', { class: 'btn-ico', type: 'button', disabled: true, 'aria-label': 'Rétablir', title: 'Rétablir (Ctrl+Y)', html: icone('retablir'), onclick: () => faireRetablir() });
  const btTheme = h('button', { class: 'btn-ico seul-pc', type: 'button', 'aria-label': 'Changer de thème', onclick: () => theme.suivant() });
  const etatSauv = h('span', { class: 'etat-sauvegarde', role: 'status', title: 'Tout est enregistré sur cet appareil' },
    h('span', { html: icone('nuage', 16) }), h('span', { class: 'libelle' }, 'Enregistré'));

  ecouter('historique:change', (e) => {
    btAnnuler.disabled = !e.peutAnnuler;
    btRetablir.disabled = !e.peutRetablir;
    btAnnuler.title = e.peutAnnuler ? `Annuler « ${e.prochainAnnuler} » (Ctrl+Z)` : 'Annuler (Ctrl+Z)';
    btRetablir.title = e.peutRetablir ? `Rétablir « ${e.prochainRetablir} » (Ctrl+Y)` : 'Rétablir (Ctrl+Y)';
  });
  const iconesTheme = { auto: ['auto', 'Thème : automatique'], clair: ['soleil', 'Thème : clair'], sombre: ['lune', 'Thème : sombre'] };
  const majTheme = (t) => { const [ico, lib] = iconesTheme[t]; btTheme.innerHTML = icone(ico); btTheme.title = lib; };
  ecouter('theme:change', majTheme);
  majTheme(theme.themeActuel());
  ecouter('sauvegarde:etat', (e) => {
    etatSauv.dataset.etat = e;
    etatSauv.querySelector('.libelle').textContent = { enCours: 'Enregistrement…', ok: 'Enregistré', erreur: 'Non enregistré !' }[e];
    if (e === 'erreur') toast('Impossible d’enregistrer sur cet appareil (espace plein ?).');
  });

  return h('header', { class: 'barre' },
    h('div', { class: 'marque' }, h('img', { src: 'icones/icon-192.png', alt: '', width: 28, height: 28 }), h('span', {}, APP.nom)),
    etatSauv,
    h('div', { class: 'barre-actions' }, btAnnuler, btRetablir,
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Suivi des ventes', title: 'Suivi des ventes', html: icone('suivi'), onclick: ouvrirSuivi }),
      btTheme,
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Réglages', title: 'Réglages', html: icone('reglages'), onclick: ouvrirReglages })),
  );
}

async function faireAnnuler() { const l = await historique.annuler(); if (l) toast(`Annulé : ${l}`); }
async function faireRetablir() { const l = await historique.retablir(); if (l) toast(`Rétabli : ${l}`); }

/* Raccourcis clavier. Ctrl+Z est géré par l'appli partout (y compris dans les champs),
   pour que l'annulation soit la même que celle des boutons. */
function raccourcis() {
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); faireAnnuler(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); faireRetablir(); }
  });
}

/* Mode hors ligne : le « service worker » garde une copie de l'appli. Il ne marche pas en file:// */
let majDemandee = false;
function installerHorsLigne() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nouveau = reg.installing;
      nouveau?.addEventListener('statechange', () => {
        if (nouveau.state === 'installed' && navigator.serviceWorker.controller) {
          toast('Nouvelle version disponible', { libelle: 'Mettre à jour', fn: () => { majDemandee = true; nouveau.postMessage('activer'); } });
        }
      });
    });
  }).catch((e) => console.warn('[sw] enregistrement impossible', e));
  // On recharge seulement quand l'utilisateur a demandé la mise à jour (pas lors de la toute première installation).
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (majDemandee) { majDemandee = false; location.reload(); } });
}

/* Appli Android : photos partagées depuis la galerie → un nouvel objet avec ces photos. */
let receptionEnCours = false;
async function recevoirPhotos() {
  if (!android || receptionEnCours) return;
  receptionEnCours = true;
  try {
    const fichiers = prendrePhotosRecues();
    if (!fichiers.length) return;
    await nouvelObjet();
    const id = etat.objetCourantId();
    const r = await ajouterFichiers(id, fichiers);
    toast(`Nouvel objet avec ${r.ajoutees} photo${r.ajoutees > 1 ? 's' : ''}`);
  } catch (e) { console.error(e); toast('Photos reçues illisibles.'); }
  finally { receptionEnCours = false; }
}

async function demarrer() {
  const racine = $('#app');
  try {
    await depot.demarrer();
    await theme.demarrer();
    await etat.demarrer();
  } catch (e) {
    console.error(e);
    racine.replaceChildren(h('div', { class: 'erreur-demarrage' },
      h('h1', {}, 'My Studio ne peut pas démarrer'),
      h('p', {}, 'Le stockage du navigateur est indisponible (navigation privée ?). Ouvre l’appli dans une fenêtre normale de Chrome ou Edge.')));
    return;
  }
  miseEnPage.ajouterPanneau(panneauObjets);
  miseEnPage.ajouterPanneau(panneauStudio);
  miseEnPage.ajouterPanneau(panneauFiche);
  miseEnPage.ajouterPanneau(panneauAnnonce);
  await miseEnPage.construire(racine, { barre: creerBarre(), centre: creerAtelier() });
  raccourcis();
  installerHorsLigne();
  document.documentElement.classList.add('pret');
  if (android) { window.myStudioRecevoir = recevoirPhotos; recevoirPhotos(); }
}

demarrer();
