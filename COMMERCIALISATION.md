# Préparer My Studio à la vente

L'appli est aujourd'hui 100 % locale (données sur l'appareil, clé IA de l'utilisateur).
Le code est découpé pour passer à une version payante sans réécrire les écrans.

## Ce qui est déjà prêt

| Besoin | Où | État |
|---|---|---|
| Une seule porte vers les données | `src/noyau/depot.js` | Toutes les lectures / écritures y passent : on y ajoutera la synchro serveur. |
| Couche IA interchangeable | `src/ia/fournisseurs.js` | Fournisseur `serveur` déjà déclaré (« IA intégrée », bientôt). |
| Clés jamais exportées | `depot.exporterTout` | Préférence `cles` exclue des sauvegardes. |
| Plateformes extensibles | `src/plateformes/` | Ajouter un fichier (eBay, Facebook Marketplace…) + l'inscrire dans `index.js`. |
| Détourage sans licence contaminante | `modeles/` | IS-Net, licence Apache 2.0 (vente possible). |
| Bibliothèques | `vendor/onnxruntime` | MIT. Polices Inter et Bricolage Grotesque : OFL. |

## Étapes pour une version payante

1. **Comptes** : un service d'authentification (ex. Supabase Auth, Firebase Auth, Clerk) ; connexion e-mail + Google.
2. **Serveur IA** (Cloudflare Worker, comme le relais de Myfav's) :
   - reçoit `{ prompt, images, schema }`, vérifie le compte et les crédits, appelle Claude avec la clé de l'entreprise ;
   - côté appli : implémenter `serveur.generer()` dans `src/ia/fournisseurs.js` (même signature que les autres).
3. **Crédits freemium** : X annonces IA gratuites par mois, puis packs ou abonnement.
4. **Paiement** : Stripe Checkout (web) ; sur Android via Google Play, la facturation Play est obligatoire pour les contenus numériques.
5. **Synchro (option)** : dans `depot.js`, file d'attente des modifications envoyées au serveur ; photos dans un stockage d'objets (R2, S3).
6. **Juridique** : mentions légales, CGU/CGV, politique de confidentialité (RGPD : photos et annonces = données personnelles possibles).
