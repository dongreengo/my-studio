/* Fenêtre « Réglages » : thème, IA (mode, fournisseur, clé, modèle), sauvegarde / restauration, infos. */
import { h } from '../noyau/utils.js';
import * as depot from '../noyau/depot.js';
import * as historique from '../noyau/historique.js';
import * as theme from '../ui/theme.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { APP } from '../config.js';
import * as ia from '../ia/ia.js';
import { creerSauvegardeComplete, restaurerSauvegardeComplete } from '../export/sauvegarde.js';
import { FOURNISSEURS } from '../ia/fournisseurs.js';

let dialogue = null;

function telechargerFichier(nom, contenu, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = h('a', { href: url, download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* Sauvegarde complète (.zip avec les photos) ou légère (.json sans les photos). */
async function exporter(avecPhotos = true) {
  const jour = new Date().toISOString().slice(0, 10);
  if (avecPhotos) {
    toast('Préparation de la sauvegarde…');
    const zip = await creerSauvegardeComplete();
    telechargerFichier(`my-studio-sauvegarde-${jour}.zip`, zip, 'application/zip');
  } else {
    const donnees = await depot.exporterTout();
    telechargerFichier(`my-studio-donnees-${jour}.json`, JSON.stringify(donnees, null, 1), 'application/json');
  }
  await depot.ecrirePref('derniereSauvegarde', Date.now());
  toast('Sauvegarde téléchargée');
}

async function importer(fichier) {
  if (!fichier) return;
  const estZip = /\.zip$/i.test(fichier.name) || fichier.type.includes('zip');
  let donnees;
  if (!estZip) { try { donnees = JSON.parse(await fichier.text()); } catch { toast('Ce fichier est illisible.'); return; } }
  if (!confirm('Remplacer toutes les données de cet appareil par celles de la sauvegarde ?')) return;
  try {
    const n = estZip ? await restaurerSauvegardeComplete(fichier) : await depot.importerTout(donnees);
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

  const entree = h('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', hidden: true, onchange: (e) => { importer(e.target.files[0]); e.target.value = ''; } });
  const espace = h('p', { class: 'muet petit' });

  const sectionIA = construireIA();

  dialogue = h('dialog', { class: 'dialogue', 'aria-labelledby': 'titre-reglages' },
    h('header', { class: 'dialogue-tete' },
      h('h2', { id: 'titre-reglages' }, 'Réglages'),
      h('button', { class: 'btn-ico', type: 'button', 'aria-label': 'Fermer', html: icone('fermer'), onclick: () => dialogue.close() })),
    h('section', {}, h('h3', {}, 'Apparence'), segTheme),
    sectionIA,
    h('section', {},
      h('h3', {}, 'Mes données'),
      h('p', { class: 'muet' }, 'Tout reste sur cet appareil. Fais une sauvegarde de temps en temps, ou pour passer sur un autre appareil. Les clés API ne sont jamais incluses.'),
      h('div', { class: 'rangee' },
        h('button', { class: 'btn', type: 'button', onclick: () => exporter(true) }, h('span', { html: icone('telecharger', 18) }), 'Sauvegarde complète (.zip)'),
        h('button', { class: 'btn', type: 'button', onclick: () => exporter(false) }, 'Sans les photos (.json)'),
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
  dialogue._maj = async () => { majTheme(); espace.textContent = await espaceUtilise(); await sectionIA._maj(); };
}

/* Section IA : mode d'écriture des annonces, fournisseur, clé (sur l'appareil uniquement), modèle. */
function construireIA() {
  const aideMode = h('p', { class: 'muet petit' });
  const segMode = h('div', { class: 'segments', role: 'radiogroup', 'aria-label': 'Mode IA' },
    ...Object.entries(ia.MODES).map(([k, m]) => h('button', { type: 'button', role: 'radio', 'data-mode': k,
      onclick: async () => { await ia.ecrireConfig({ mode: k }); maj(); } }, m.libelle)));
  const choixF = h('select', { class: 'champ', id: 'ia-fournisseur', onchange: async (e) => { await ia.ecrireConfig({ fournisseur: e.target.value }); maj(); } },
    ...Object.values(FOURNISSEURS).map((f) => h('option', { value: f.id, disabled: f.bientot || null }, f.nom + (f.bientot ? ' (bientôt)' : ''))));
  const cle = h('input', { class: 'champ', id: 'ia-cle', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Colle ta clé ici',
    onchange: async (e) => { await ia.ecrireCle(choixF.value, e.target.value); toast(e.target.value ? 'Clé enregistrée sur cet appareil' : 'Clé effacée'); } });
  const lienCle = h('a', { target: '_blank', rel: 'noopener' }, 'Obtenir une clé');
  const modele = h('input', { class: 'champ', id: 'ia-modele', type: 'text', autocomplete: 'off', spellcheck: 'false',
    onchange: async (e) => { const c = await ia.lireConfig(); await ia.ecrireConfig({ modeles: { ...c.modeles, [choixF.value]: e.target.value.trim() } }); maj(); } });
  const photos = h('input', { type: 'checkbox', id: 'ia-photos', onchange: (e) => ia.ecrireConfig({ envoyerPhotos: e.target.checked }) });
  const resultat = h('p', { class: 'petit', role: 'status' });
  const btTester = h('button', { class: 'btn', type: 'button', onclick: async () => {
    resultat.textContent = 'Test en cours…'; btTester.disabled = true;
    try { await ia.tester(choixF.value); resultat.textContent = '✓ La clé fonctionne.'; }
    catch (e) { resultat.textContent = e.message; }
    btTester.disabled = false;
  } }, 'Tester la clé');

  const blocCle = h('div', { class: 'formulaire' },
    h('label', { class: 'bloc-champ', for: 'ia-fournisseur' }, h('span', { class: 'etiquette' }, 'Mon IA'), choixF),
    h('label', { class: 'bloc-champ', for: 'ia-cle' }, h('span', { class: 'etiquette' }, 'Clé API'), cle),
    h('p', { class: 'muet petit' }, 'Ta clé reste uniquement sur cet appareil et n’est jamais incluse dans les sauvegardes. ', lienCle, '.'),
    h('label', { class: 'bloc-champ', for: 'ia-modele' }, h('span', { class: 'etiquette' }, 'Modèle (modifiable)'), modele),
    h('label', { class: 'case' }, photos, ' Envoyer les 3 premières photos à l’IA'),
    h('div', { class: 'rangee' }, btTester), resultat);

  const section = h('section', {}, h('h3', {}, 'Rédaction des annonces'), segMode, aideMode, blocCle);
  async function maj() {
    const c = await ia.lireConfig();
    segMode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === c.mode)));
    aideMode.textContent = ia.MODES[c.mode].aide;
    blocCle.hidden = c.mode !== 'cle';
    choixF.value = c.fournisseur;
    const f = FOURNISSEURS[c.fournisseur];
    cle.value = await ia.lireCle(c.fournisseur);
    lienCle.href = f.aideCle || '#';
    modele.value = ia.modeleDe(c, c.fournisseur);
    modele.placeholder = f.modeleDefaut || '';
    photos.checked = c.envoyerPhotos;
    resultat.textContent = '';
  }
  section._maj = maj;
  return section;
}

export function ouvrirReglages() {
  if (!dialogue) construire();
  dialogue._maj();
  dialogue.showModal();
}
