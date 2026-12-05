/* Fenêtre « Réglages » : thème, sauvegarde / restauration des données, infos.
   Étape 1 : on y ajoutera le choix du mode d'IA et les clés API. */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import * as theme from '../ui/theme.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { APP } from '../config.js';

let dialogue = null;

function telechargerFichier(nom, contenu, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = h('a', { href: url, download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exporter() {
  const donnees = await depot.exporterTout();
  const jour = new Date().toISOString().slice(0, 10);
  telechargerFichier(`my-studio-sauvegarde-${jour}.json`, JSON.stringify(donnees, null, 1), 'application/json');
  await depot.ecrirePref('derniereSauvegarde', Date.now());
  toast('Sauvegarde téléchargée');
}

async function importer(fichier) {
  if (!fichier) return;
  let donnees;
  try { donnees = JSON.parse(await fichier.text()); } catch { toast('Ce fichier est illisible.'); return; }
  if (!confirm('Remplacer toutes les données de cet appareil par celles de la sauvegarde ?')) return;
  try {
    const n = await depot.importerTout(donnees);
    historique.vider(); // l'historique d'avant ne correspond plus aux données
    await theme.appliquer(await depot.lirePref('theme', 'auto'));
    toast(`${n} objet${n > 1 ? 's' : ''} restauré${n > 1 ? 's' : ''}. La page va se recharger.`);
    setTimeout(() => location.reload(), 1200); // recharge pour appliquer la disposition restaurée
  } catch (e) { toast(e.message || 'Import impossible.'); }
}

async function espaceUtilise() {
  try {
    const { usage, quota } = await navigator.storage.estimate();
    const mo = (o) => (o / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    return `${mo(usage)} Mo utilisés sur ${mo(quota)} Mo disponibles`;
  } catch { return ''; }
}

function construire() {
  const segTheme = h('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Thème' },
    ...[['auto', 'Automatique', 'auto'], ['clair', 'Clair', 'soleil'], ['sombre', 'Sombre', 'lune']].map(([k, lib, ico]) =>
      h('button', { type: 'button', role: 'radio', 'data-theme-choix': k, onclick: () => { theme.choisir(k); majTheme(); } },
        h('span', { html: icone(ico, 18) }), lib)));
  function majTheme() {
    segTheme.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeChoix === theme.themeActuel())));
  }

  const entree = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => { importer(e.target.files[0]); e.target.value = ''; } });
  const espace = h('p', { class: 'muet petit' });

  dialogue = h('dialog', { class: 'dialogue', 'aria-labelledby': 'titre-reglages' },
    h('header', { class: 'dialogue-tete' },
      h('h2', { id: 'titre-reglages' }, 'Réglages'),
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Fermer', html: icone('fermer'), onclick: () => dialogue.close() })),
    h('section', {}, h('h3', {}, 'Apparence'), segTheme),
    h('section', {},
      h('h3', {}, 'Mes données'),
      h('p', { class: 'muet' }, 'Tout reste sur cet appareil. Fais une sauvegarde de temps en temps, ou pour passer sur un autre appareil.'),
      h('div', { class: 'rangee' },
        h('button', { class: 'btn', type: 'button', onclick: exporter }, h('span', { html: icone('telecharger', 18) }), 'Sauvegarder'),
        h('button', { class: 'btn', type: 'button', onclick: () => entree.click() }, h('span', { html: icone('envoyer', 18) }), 'Restaurer'),
        entree),
      espace),
    h('section', {},
      h('h3', {}, 'Disposition'),
      h('button', { class: 'btn', type: 'button', onclick: async () => { await depot.ecrirePref('disposition', null); location.reload(); } },
        'Remettre les panneaux à leur place')),
    h('footer', { class: 'muet petit' }, `${APP.nom} · version ${APP.version}`),
  );
  dialogue.addEventListener('click', (e) => { if (e.target === dialogue) dialogue.close(); }); // clic hors de la fenêtre
  document.body.append(dialogue);
  dialogue._maj = async () => { majTheme(); espace.textContent = await espaceUtilise(); };
}

export function ouvrirReglages() {
  if (!dialogue) construire();
  dialogue._maj();
  dialogue.showModal();
}
