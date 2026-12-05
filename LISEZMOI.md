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

- Version en ligne : https://dongreengo.github.io/my-studio/ puis Chrome → ⋮ → « Ajouter à l'écran d'accueil ».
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
  panneaux/           Objets, Fiche, Atelier (centre), Studio photo, Annonce, Suivi des ventes, Réglages
  photos/             import, rendu non destructif (recette par photo)
  detourage/          IS-Net dans un Web Worker (onnxruntime-web, vendor/)
  plateformes/        une fiche par plateforme (Leboncoin, Vinted) : limites, ton, catégories, format photo
                      → ajouter une plateforme = ajouter un fichier + l'inscrire dans index.js
  annonce/            modèles hors ligne, prompt + schéma JSON + lecture des réponses, génération
  ia/                 couche IA unique : Claude, Gemini, OpenAI (clé de l'utilisateur), place prévue pour un serveur
  export/             photos par plateforme, zip, partage, sauvegarde complète
```

## IA

- Trois modes (Réglages) : sans IA (modèles intégrés), « Copier vers mon IA » (copier-coller), clé API.
- Les clés sont dans la préférence `cles` d'IndexedDB, jamais exportées dans les sauvegardes.
- Claude : `claude-opus-5-5`, effort `low`, sortie JSON stricte, secours automatique côté serveur (`fallbacks`).
- Les noms de modèles se changent dans Réglages si un fournisseur en change.
- Limites de caractères des plateformes : non publiées officiellement, réglées dans `src/plateformes/*.js`.

## Raccourcis

- Ctrl+Z : annuler · Ctrl+Y ou Ctrl+Maj+Z : rétablir
- Échap : fermer la feuille ouverte (téléphone)

## Publier une nouvelle version

1. Augmenter la version dans `src/config.js` **et** dans `sw.js` (même numéro).
2. Ajouter tout nouveau fichier à la liste `FICHIERS` de `sw.js`.
3. Envoyer sur GitHub. À la prochaine ouverture, l'appli propose « Mettre à jour ».
