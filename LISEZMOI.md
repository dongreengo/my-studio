# My Studio

Des photos de tes objets aux annonces Leboncoin et Vinted, prêtes à publier.
Appli web installable (PWA), qui marche hors ligne. Tes données restent sur ton appareil.

## Lancer sur le PC

1. Dans ce dossier : double-clic sur **Lancer My Studio.cmd** (si Windows affiche « Windows a protégé votre ordinateur » : « Informations complémentaires » → « Exécuter quand même »).
2. L'appli s'ouvre dans ton navigateur (adresse `http://localhost:8770`).
3. Pour l'installer comme une vraie appli : dans Chrome ou Edge, icône « Installer » au bout de la barre d'adresse.
4. Pour arrêter : ferme la fenêtre noire. Une fois installée, l'appli démarre même sans elle.

Ouvrir `index.html` par double-clic ne marche pas : le navigateur bloque les modules JavaScript en `file://`.

## Sur le téléphone

- Version en ligne : publiée sur GitHub Pages dès que le dépôt est créé, puis Chrome → ⋮ → « Installer l'application ».
- Version APK : à l'étape 2 (coquille Android reprise de Myfav's).

## Organisation du code

```
index.html            page unique
manifest.webmanifest  fiche d'installation (nom, icônes, couleurs)
sw.js                 copie hors ligne de l'appli (augmenter VERSION à chaque mise à jour)
lancer.ps1            petit serveur local pour le PC
css/                  base (couleurs, boutons), mise-en-page (panneaux, feuilles), composants
polices/              Inter + Bricolage Grotesque (licence OFL), embarquées pour le hors ligne
icones/               icônes de l'appli
src/
  main.js             démarrage, barre du haut, raccourcis, mises à jour
  config.js           version et réglages généraux
  noyau/              données et logique, sans affichage
    stockage.js         IndexedDB + migrations de la base
    depot.js            SEULE porte d'accès aux données (prêt pour une future synchronisation)
    historique.js       annuler / rétablir
    etat.js             objet ouvert
    bus.js, utils.js    évènements, petits outils
  ui/                 mise en page à panneaux, thème, toast, icônes
  panneaux/           Objets, Fiche, Atelier (centre), Réglages
```

Les étapes suivantes ajouteront `src/photos/`, `src/detourage/`, `src/ia/` (fournisseurs d'IA), `src/plateformes/` (Leboncoin, Vinted…), `src/export/`.

## Raccourcis

- Ctrl+Z : annuler · Ctrl+Y ou Ctrl+Maj+Z : rétablir
- Échap : fermer la feuille ouverte (téléphone)

## Publier une nouvelle version

1. Augmenter la version dans `src/config.js` **et** dans `sw.js` (même numéro).
2. Ajouter tout nouveau fichier à la liste `FICHIERS` de `sw.js`.
3. Envoyer sur GitHub. À la prochaine ouverture, l'appli propose « Mettre à jour ».
