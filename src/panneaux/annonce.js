/* Panneau « Annonce » : infos utiles, rédaction (sans IA / copier vers mon IA / clé API),
   textes par plateforme avec compteurs et boutons « copier », aide au prix, réponses aux acheteurs. */
import { h, fmtPrix } from '../noyau/utils.js';
import { ecouter } from '../noyau/bus.js';
import * as depot from '../noyau/depot.js';
import * as etat from '../noyau/etat.js';
import { icone } from '../ui/icones.js';
import { toast } from '../ui/toast.js';
import { PLATEFORMES, plateforme } from '../plateformes/index.js';
import { ETATS } from '../annonce/modeles.js';
import * as gen from '../annonce/generer.js';
import * as ia from '../ia/ia.js';
import { FOURNISSEURS } from '../ia/fournisseurs.js';
import { ouvrirReglages } from './reglages.js';
import * as exp from '../export/export.js';
import * as historique from '../noyau/historique.js';

const INFOS = [
  ['marque', 'Marque', 'Ex. : Levi’s, Moulinex…'],
  ['modele', 'Modèle / référence', 'Ex. : 501, XL-200…'],
  ['etat', 'État', null],
  ['taille', 'Taille / pointure', 'Ex. : M, 38, 6 ans'],
  ['dimensions', 'Dimensions', 'Ex. : 40 × 30 × 15 cm'],
  ['couleur', 'Couleur', ''],
  ['matiere', 'Matière', 'Ex. : cuir, coton, bois…'],
  ['defauts', 'Défauts', 'Ex. : petite rayure au dos', true],
  ['accessoires', 'Accessoires inclus', 'Ex. : boîte, câble, notice'],
  ['details', 'Autres détails', 'Tout ce qui peut aider : année, usage, raison de la vente…', true],
];

async function copierAvecMessage(texte, quoi) {
  if (!texte) { toast('Rien à copier.'); return; }
  toast((await gen.copier(texte)) ? `${quoi} copié` : 'Copie impossible : sélectionne le texte à la main.');
}

export const panneauAnnonce = {
  id: 'annonce',
  titre: 'Annonce',
  etapes: [6, 7],
  titreCourt: 'Annonce',
  icone: 'annonce',
  zone: 'droite',
  monter(corps) {
    let idAffiche = null;
    let config = null;
    let enCours = null;              // AbortController de l'appel IA en cours
    const objet = () => (idAffiche ? depot.obtenirObjet(idAffiche) : null);
    const annonce = () => objet()?.annonce || {};

    /* ----- Infos pour l'annonce ----- */
    const champsInfos = {};
    const grilleInfos = h('div', { class: 'formulaire' }, ...INFOS.map(([cle, lib, ph, multi]) => {
      const id = `annonce-${cle}`;
      let el;
      if (cle === 'etat') {
        el = h('select', { class: 'champ', id }, h('option', { value: '' }, '—'), ...ETATS.map((e) => h('option', { value: e }, e)));
      } else {
        el = h(multi ? 'textarea' : 'input', { class: 'champ', id, rows: multi ? 2 : null, type: multi ? null : 'text', placeholder: ph, autocomplete: 'off' });
      }
      el.addEventListener(cle === 'etat' ? 'change' : 'input', () => {
        const infos = { ...(annonce().infos || {}), [cle]: el.value };
        gen.majAnnonce(idAffiche, { infos }, lib, `${idAffiche}:info-${cle}`);
      });
      champsInfos[cle] = el;
      return h('label', { class: 'bloc-champ', for: id }, h('span', { class: 'etiquette' }, lib), el);
    }));
    const blocInfos = h('details', { class: 'pli', open: true },
      h('summary', {}, 'Infos pour l’annonce'),
      h('p', { class: 'muet petit' }, 'Le titre, le type et les prix viennent de la fiche. Plus tu en mets, meilleure est l’annonce.'),
      grilleInfos);

    /* ----- Rédaction ----- */
    const ligneMode = h('p', { class: 'petit mode-ia' });
    const btRediger = h('button', { class: 'btn principal large', type: 'button', onclick: () => rediger() });
    const zoneReponse = h('textarea', { class: 'champ', rows: 5, id: 'annonce-reponse', placeholder: 'Colle ici toute la réponse de ton IA…' });
    const blocCopier = h('div', { class: 'formulaire', hidden: true },
      h('ol', { class: 'etapes petit' },
        h('li', {}, 'Clique sur « Copier la demande ».'),
        h('li', {}, 'Colle-la dans ChatGPT, Gemini ou Claude (joins aussi les photos si tu veux).'),
        h('li', {}, 'Copie toute sa réponse et colle-la ci-dessous.')),
      h('label', { class: 'bloc-champ', for: 'annonce-reponse' }, h('span', { class: 'etiquette' }, 'Réponse de ton IA'), zoneReponse),
      h('button', { class: 'btn large', type: 'button', onclick: async () => {
        try { await gen.collerReponse(idAffiche, zoneReponse.value); zoneReponse.value = ''; toast('Annonce remplie à partir de la réponse'); }
        catch (e) { toast(e.message); }
      } }, h('span', { html: icone('ok', 18) }), 'Utiliser cette réponse'));
    const etatIA = h('p', { class: 'petit', role: 'status' });

    async function rediger() {
      if (!idAffiche) return;
      const id = idAffiche;
      if (config.mode === 'sansIA') { await gen.genererHorsLigne(id); toast('Annonce rédigée', { libelle: 'Annuler', fn: () => import('../noyau/historique.js').then((m) => m.annuler()) }); return; }
      if (config.mode === 'copier') { await copierAvecMessage(gen.promptACopier(id), 'Demande'); return; }
      if (enCours) { enCours.abort(); return; }
      enCours = new AbortController();
      majBouton();
      etatIA.textContent = `${FOURNISSEURS[config.fournisseur]?.nom || 'L’IA'} rédige l’annonce…`;
      try {
        await gen.genererAvecIA(id, { signal: enCours.signal });
        etatIA.textContent = '';
        toast('Annonce rédigée par l’IA', { libelle: 'Annuler', fn: () => import('../noyau/historique.js').then((m) => m.annuler()) });
      } catch (e) {
        etatIA.textContent = e.name === 'AbortError' ? 'Rédaction arrêtée.' : (e.message || 'Erreur inconnue');
        if (e.name !== 'AbortError' && /Failed to fetch|NetworkError/i.test(e.message)) etatIA.textContent = 'Connexion à l’IA impossible (réseau ou blocage du navigateur).';
      }
      enCours = null;
      majBouton();
    }

    function majBouton() {
      if (!config) return;
      const lib = { sansIA: 'Rédiger l’annonce', copier: 'Copier la demande', cle: enCours ? 'Arrêter' : 'Rédiger avec mon IA' }[config.mode];
      btRediger.replaceChildren(h('span', { html: icone(config.mode === 'copier' ? 'copier' : 'baguette', 18) }), lib);
      blocCopier.hidden = config.mode !== 'copier';
      const f = FOURNISSEURS[config.fournisseur];
      ligneMode.replaceChildren(
        h('span', { class: 'muet' }, 'Mode : '),
        h('strong', {}, config.mode === 'cle' ? f?.nom || '' : ia.MODES[config.mode].libelle), ' · ',
        h('button', { class: 'lien', type: 'button', onclick: ouvrirReglages }, 'changer'));
    }

    /* ----- Textes par plateforme ----- */
    let platActive = PLATEFORMES[0].id;
    const ongletsPlat = h('div', { class: 'segments', role: 'tablist', 'aria-label': 'Plateforme' },
      ...PLATEFORMES.map((p) => h('button', { type: 'button', role: 'tab', 'data-plat': p.id,
        onclick: () => { platActive = p.id; remplirTextes(true); } }, h('span', { class: 'pastille', style: `background:${p.couleur}` }), p.nom)));

    const compteur = () => h('span', { class: 'compteur' });
    const cTitre = compteur(), cDesc = compteur();
    const titre = h('input', { class: 'champ', id: 'annonce-titre', type: 'text', autocomplete: 'off' });
    const description = h('textarea', { class: 'champ', id: 'annonce-description', rows: 10 });
    const categorie = h('input', { class: 'champ', id: 'annonce-categorie', type: 'text', autocomplete: 'off', list: 'annonce-categories' });
    const listeCat = h('datalist', { id: 'annonce-categories' });
    const motsCles = h('input', { class: 'champ', id: 'annonce-mots', type: 'text', autocomplete: 'off', placeholder: 'séparés par des virgules' });

    function majTexte(champ, valeur) {
      const textes = { ...(annonce().textes || {}) };
      textes[platActive] = { ...(textes[platActive] || {}), [champ]: valeur };
      gen.majAnnonce(idAffiche, { textes }, 'Modifier l’annonce', `${idAffiche}:${platActive}:${champ}`);
    }
    titre.addEventListener('input', () => { majTexte('titre', titre.value); compter(); });
    description.addEventListener('input', () => { majTexte('description', description.value); compter(); });
    categorie.addEventListener('input', () => majTexte('categorie', categorie.value));
    motsCles.addEventListener('input', () => majTexte('motsCles', motsCles.value.split(',').map((m) => m.trim()).filter(Boolean)));

    function compter() {
      const p = plateforme(platActive);
      for (const [el, c, max] of [[titre, cTitre, p.titreMax], [description, cDesc, p.descriptionMax]]) {
        c.textContent = `${el.value.length} / ${max}`;
        c.classList.toggle('trop', el.value.length > max);
      }
    }

    const champCopiable = (id, lib, el, extra) => h('div', { class: 'bloc-champ' },
      h('span', { class: 'etiquette ligne-etiquette' }, h('label', { for: id }, lib), extra || null,
        h('button', { class: 'btn-ico petit', type: 'button', title: `Copier ${lib.toLowerCase()}`, 'aria-label': `Copier ${lib.toLowerCase()}`, html: icone('copier', 16),
          onclick: () => copierAvecMessage(el.value, lib) })), el);

    const blocTextes = h('div', { class: 'formulaire' },
      ongletsPlat,
      champCopiable('annonce-titre', 'Titre', titre, cTitre),
      champCopiable('annonce-description', 'Description', description, cDesc),
      champCopiable('annonce-categorie', 'Catégorie', categorie), listeCat,
      champCopiable('annonce-mots', 'Mots clés', motsCles),
      h('button', { class: 'btn large', type: 'button', onclick: () => {
        const prix = objet()?.prix.affiche;
        copierAvecMessage([titre.value, '', description.value, prix != null ? `\nPrix : ${fmtPrix(prix)}` : ''].join('\n').trim(), 'Titre et description');
      } }, h('span', { html: icone('copier', 18) }), 'Tout copier'),
      h('p', { class: 'muet petit conseil' }));

    /* ----- Aide au prix ----- */
    const blocPrix = h('div', { class: 'aide-prix' });
    function remplirPrix() {
      const o = objet(); if (!o) return;
      const a = o.annonce || {};
      const { achat, affiche } = o.prix;
      const lignes = [];
      if (a.prixConseille) {
        const { min, max, justification } = a.prixConseille;
        const milieu = Math.round((min + max) / 2);
        lignes.push(h('p', {}, h('strong', {}, `Prix conseillé : ${fmtPrix(min)} à ${fmtPrix(max)}`)));
        if (justification) lignes.push(h('p', { class: 'muet petit' }, justification));
        lignes.push(h('button', { class: 'btn', type: 'button', onclick: async () => {
          const avant = depot.obtenirObjet(idAffiche);
          const { executer } = await import('../noyau/historique.js');
          await executer({ libelle: 'Prix affiché', faire: () => depot.majObjet(avant.id, { prix: { ...avant.prix, affiche: milieu } }), defaire: () => depot.majObjet(avant.id, { prix: avant.prix }) });
          toast(`Prix affiché : ${fmtPrix(milieu)}`);
        } }, `Afficher à ${fmtPrix(milieu)}`));
      } else {
        lignes.push(h('p', { class: 'muet petit' }, config?.mode === 'sansIA'
          ? 'Astuce : en mode IA, tu obtiens aussi une fourchette de prix conseillée.'
          : 'Rédige l’annonce pour obtenir une fourchette de prix conseillée.'));
      }
      if (achat != null && affiche != null) {
        const marge = affiche - achat;
        lignes.push(h('p', { class: marge < 0 ? 'negatif' : '' }, `Marge si vendu au prix affiché : ${fmtPrix(marge)}${achat > 0 ? ` (${Math.round((marge / achat) * 100)} %)` : ''}`));
        lignes.push(h('p', { class: 'muet petit' }, `Prévois une marge de négociation : à ${fmtPrix(affiche)}, on te proposera souvent autour de ${fmtPrix(Math.round(affiche * 0.85))}.`));
      }
      if (a.remarques) lignes.push(h('p', { class: 'petit' }, '💡 ', a.remarques));
      blocPrix.replaceChildren(...lignes);
    }

    /* ----- Réponses aux acheteurs ----- */
    const listeReponses = h('div', { class: 'reponses' });
    let edition = false;
    async function remplirReponses() {
      const liste = await gen.lireReponses();
      const o = objet();
      listeReponses.replaceChildren(...liste.map((r, i) => edition
        ? h('div', { class: 'reponse edition' },
          h('input', { class: 'champ', value: r.titre, 'aria-label': 'Nom de la réponse', onchange: (e) => sauver(i, { titre: e.target.value }) }),
          h('textarea', { class: 'champ', rows: 3, 'aria-label': 'Texte de la réponse', onchange: (e) => sauver(i, { texte: e.target.value }) }, r.texte),
          h('button', { class: 'btn-ico petit', type: 'button', 'aria-label': 'Supprimer', title: 'Supprimer', html: icone('corbeille', 16), onclick: () => sauver(i, null) }))
        : h('button', { class: 'reponse', type: 'button', title: 'Copier', onclick: () => copierAvecMessage(o ? gen.remplirReponse(r.texte, o) : r.texte, `« ${r.titre} »`) },
          h('span', { class: 'reponse-titre' }, r.titre), h('span', { class: 'muet petit' }, o ? gen.remplirReponse(r.texte, o) : r.texte),
          h('span', { html: icone('copier', 16) }))));
      if (edition) listeReponses.append(h('div', { class: 'rangee' },
        h('button', { class: 'btn', type: 'button', onclick: () => sauver(liste.length, { titre: 'Nouvelle réponse', texte: 'Bonjour, ' }) }, h('span', { html: icone('plus', 16) }), 'Ajouter'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { await gen.ecrireReponses(null); remplirReponses(); } }, 'Remettre les réponses d’origine')));
    }
    async function sauver(i, champs) {
      const liste = [...(await gen.lireReponses())];
      if (champs === null) liste.splice(i, 1); else liste[i] = { ...(liste[i] || {}), ...champs };
      await gen.ecrireReponses(liste);
      remplirReponses();
    }
    const btEditer = h('button', { class: 'lien', type: 'button', onclick: () => { edition = !edition; btEditer.textContent = edition ? 'Terminer' : 'Modifier'; remplirReponses(); } }, 'Modifier');
    const blocReponses = h('details', { class: 'pli' },
      h('summary', {}, 'Réponses aux acheteurs'),
      h('p', { class: 'muet petit' }, 'Touche une réponse pour la copier. {prix} et {titre} sont remplacés automatiquement. ', btEditer),
      listeReponses);

    /* ----- Publier : photos prêtes, partage, zip, « publié sur » ----- */
    let format = 'jpg';
    const segFormat = h('div', { class: 'segments compacts', role: 'radiogroup', 'aria-label': 'Format des photos' },
      ...Object.entries(exp.FORMATS).map(([k, f]) => h('button', { type: 'button', role: 'radio', 'data-format': k, 'aria-checked': String(k === format),
        onclick: () => { format = k; depot.ecrirePref('formatExport', k); majFormat(); } }, f.libelle)));
    const majFormat = () => segFormat.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.format === format)));
    depot.lirePref('formatExport', 'jpg').then((f) => { format = f; majFormat(); });
    const auFormat = h('input', { type: 'checkbox', checked: true, id: 'annonce-auformat' });
    const etatExport = h('p', { class: 'petit muet', role: 'status' });
    const options = () => ({ format, formatPlateforme: auFormat.checked });
    const occupe = async (bt, fn) => {
      if (!objet()?.photos.length) { toast('Ajoute d’abord des photos.'); return; }
      bt.disabled = true;
      try { await fn(); } catch (e) { if (e.name !== 'AbortError') toast(e.message || 'Export impossible.'); }
      bt.disabled = false; etatExport.textContent = '';
    };
    const btTelecharger = h('button', { class: 'btn large', type: 'button', onclick: () => occupe(btTelecharger, async () => {
      etatExport.textContent = 'Préparation des photos…';
      const n = await exp.telechargerPhotos(idAffiche, platActive, options());
      toast(`${n} photo${n > 1 ? 's' : ''} prête${n > 1 ? 's' : ''} pour ${plateforme(platActive).nom}`);
    }) });
    const btPartager = h('button', { class: 'btn principal large', type: 'button', hidden: !exp.partageDisponible(), onclick: () => occupe(btPartager, async () => {
      etatExport.textContent = 'Préparation des photos…';
      const t = annonce().textes?.[platActive];
      if (t?.description) await gen.copier(t.description); // beaucoup d'applis ignorent le texte partagé : on le met aussi dans le presse-papiers
      await exp.partager(idAffiche, platActive, options());
      if (t?.description) toast('Description copiée : colle-la dans l’annonce');
    }) });
    const btZip = h('button', { class: 'btn large', type: 'button', onclick: () => occupe(btZip, async () => {
      await exp.zipObjet(idAffiche, options(), (i, n) => { etatExport.textContent = `Photo ${i + 1} / ${n}…`; });
      toast('Zip téléchargé (un dossier par plateforme)');
    }) }, h('span', { html: icone('telecharger', 18) }), 'Tout en .zip (photos + textes)');
    const casesPubliees = h('div', { class: 'rangee' });
    function remplirPubliees() {
      const o = objet(); if (!o) return;
      btTelecharger.replaceChildren(h('span', { html: icone('telecharger', 18) }), `Photos pour ${plateforme(platActive).nom}`);
      btPartager.replaceChildren(h('span', { html: icone('partager', 18) }), `Partager vers ${plateforme(platActive).nom}…`);
      casesPubliees.replaceChildren(...PLATEFORMES.map((p) => h('label', { class: 'case' },
        h('input', { type: 'checkbox', checked: o.plateformes.includes(p.id), onchange: (e) => publieSur(p.id, e.target.checked) }), `En ligne sur ${p.nom}`)));
    }
    async function publieSur(platId, oui) {
      const avant = depot.obtenirObjet(idAffiche);
      const plats = oui ? [...new Set([...avant.plateformes, platId])] : avant.plateformes.filter((x) => x !== platId);
      const champs = { plateformes: plats };
      if (oui && avant.statut === 'brouillon') { champs.statut = 'enLigne'; champs.dates = { ...avant.dates, enLigne: avant.dates.enLigne || Date.now() }; }
      await historique.executer({ libelle: oui ? `En ligne sur ${plateforme(platId).nom}` : `Retiré de ${plateforme(platId).nom}`,
        faire: () => depot.majObjet(avant.id, champs),
        defaire: () => depot.majObjet(avant.id, { plateformes: avant.plateformes, statut: avant.statut, dates: avant.dates }) });
    }
    const blocPublier = h('details', { class: 'pli', open: true },
      h('summary', {}, 'Publier'),
      h('div', { class: 'formulaire' },
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Format des photos'), segFormat),
        h('label', { class: 'case petit', for: 'annonce-auformat' }, auFormat, 'Recadrer au format conseillé par la plateforme'),
        btPartager, btTelecharger, btZip, etatExport,
        h('div', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, 'Où est-il publié ?'), casesPubliees)));

    const formulaire = h('div', { class: 'formulaire' },
      blocInfos,
      h('div', { class: 'bloc-rediger' }, ligneMode, btRediger, etatIA, blocCopier),
      blocTextes,
      h('details', { class: 'pli', open: true }, h('summary', {}, 'Aide au prix'), blocPrix),
      blocPublier,
      blocReponses);
    const vide = h('p', { class: 'vide-msg' }, 'Ouvre ou crée un objet pour rédiger son annonce.');
    corps.append(formulaire, vide);

    /* Remplit les textes de la plateforme active sans écraser une saisie en cours. */
    function remplirTextes(changement) {
      const p = plateforme(platActive);
      ongletsPlat.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.plat === platActive)));
      ongletsPlat.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.plat === platActive)));
      const t = annonce().textes?.[platActive] || {};
      // On ne réécrit un champ que si sa valeur diffère (annuler, autre objet…) : la saisie en cours n'est pas perturbée.
      const poser = (el, v) => { if (el.value !== v) el.value = v; };
      poser(titre, t.titre || ''); poser(description, t.description || ''); poser(categorie, t.categorie || '');
      const mots = (t.motsCles || []).join(', ');
      const motsSaisis = motsCles.value.split(',').map((m) => m.trim()).filter(Boolean).join(', ');
      if (motsSaisis !== mots) motsCles.value = mots; // « mug, » en cours de frappe reste tel quel
      titre.placeholder = `${p.titreMax} caractères max.`;
      description.placeholder = 'Clique sur « Rédiger » ou écris ta description ici.';
      if (changement || !listeCat.childElementCount || listeCat.dataset.plat !== platActive) {
        listeCat.replaceChildren(...p.categories.map((c) => h('option', { value: c })));
        listeCat.dataset.plat = platActive;
      }
      blocTextes.querySelector('.conseil').textContent = p.conseils.join(' ');
      compter();
      remplirPubliees();
    }

    function remplir() {
      const o = etat.objetCourantId() ? depot.obtenirObjet(etat.objetCourantId()) : null;
      formulaire.hidden = !o; vide.hidden = !!o;
      if (!o) { idAffiche = null; return; }
      const change = idAffiche !== o.id;
      idAffiche = o.id;
      const infos = o.annonce?.infos || {};
      for (const [cle, el] of Object.entries(champsInfos)) {
        const v = infos[cle] || ''; if (el.value !== v) el.value = v;
      }
      if (change) { blocInfos.open = !Object.values(infos).some(Boolean) || !o.annonce?.textes; etatIA.textContent = ''; zoneReponse.value = ''; }
      remplirTextes(change);
      remplirPrix();
      if (change) remplirReponses();
    }

    ecouter('selection:change', remplir);
    ecouter('objets:change', ({ id, tout } = {}) => { if (tout || id === etat.objetCourantId()) { remplir(); if (!edition) remplirReponses(); } });
    ecouter('ia:change', (c) => { config = c; majBouton(); remplirPrix(); });
    ia.lireConfig().then((c) => { config = c; majBouton(); remplir(); });
  },
};
