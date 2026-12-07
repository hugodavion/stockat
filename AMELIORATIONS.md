# Améliorations futures

Liste des chantiers repérés mais pas encore faits, du plus important au moins important.

## Obligations légales

### Logiciel de caisse certifié (loi anti-fraude à la TVA)
- **Le problème** : une boutique assujettie à la TVA qui enregistre des ventes à des particuliers doit utiliser un logiciel de caisse certifié (type NF525 ou certification équivalente, article 286 du CGI). Stockat ne l'est pas.
- **Qui est concerné** : les boutiques qui facturent la TVA (régime normal ou TVA sur la marge). Les micro-entreprises en franchise de TVA (« TVA non applicable, art. 293 B ») ne le sont pas.
- **À faire** :
  1. Recenser le régime de TVA de chaque cliente et faire confirmer les règles par un comptable.
  2. Si besoin, mettre les ventes aux normes. Déjà fait en 1.5.0 : livre des recettes, clôtures journalières facultatives avec totaux cumulés et empreintes, archives avec empreintes. Reste : ventes inaltérables (pas d'effacement, seulement des annulations tracées), clôtures mensuelles et annuelles, journal des événements.
  3. Puis passer une certification par un organisme accrédité (coût et délai à chiffrer), ou orienter ces clientes vers une caisse certifiée et garder Stockat pour le stock.

## Fonctions pour les boutiques d'occasion

### Paiement en plusieurs fois (échelonné)
- **Le besoin** : encaisser une vente en plusieurs fois à des dates différentes, avec suivi du reste à payer. (Le paiement en plusieurs moyens le jour de la vente est déjà disponible depuis la 1.5.0.)
- **À faire** : associer une date à chaque règlement, suivre le solde restant dû sur la vente et inscrire chaque encaissement au livre des recettes à sa date réelle.

## Distribution et mises à jour

### Avertissement Windows SmartScreen
- **Le problème** : sans certificat de signature reconnu, Windows peut afficher « Windows a protégé votre ordinateur » à l'installation.
- **À faire** : acheter un certificat de signature de code (OV ou EV, ou le service Azure Trusted Signing) et le brancher dans la CI (`CSC_LINK` / `CSC_KEY_PASSWORD`). C'est payant, mais rien n'est à changer dans le code.

### Vérifier la signature de l'installateur téléchargé
- **Le problème** : la mise à jour automatique vérifie l'empreinte annoncée dans `latest.yml`, mais ce fichier vient du même dépôt GitHub que l'installateur. Si le compte GitHub était piraté, une fausse mise à jour serait acceptée.
- **À faire** : une fois un vrai certificat en place, vérifier avant l'installation que l'installateur est signé par le même éditeur que le Stockat installé (signature Authenticode). En attendant, protéger le compte GitHub par la double authentification.

### Fin de transition du miroir `stockat-releases`
- Depuis la 1.5.3, le dépôt `hugodavion/stockat` est public et héberge directement les releases et `latest.yml`. Le miroir `hugodavion/stockat-releases` ne sert plus qu'à faire passer en 1.5.3 les installations ≤ 1.5.2.
- **À faire** : une fois toutes les boutiques passées en 1.5.3 ou plus, retirer l'étape miroir dans `.github/workflows/ci.yml` puis supprimer `stockat-releases`.

## Autres pistes

- **Remontée des problèmes** : un bouton « Envoyer un rapport » qui prépare un courriel avec la version et la dernière erreur, pour savoir quand une cliente a un souci.
- **Changement d'ordinateur** : un assistant « Transférer Stockat vers un nouveau PC » (sauvegarde complète avec photos, puis restauration guidée).
- **Code** : continuer à alléger les fichiers les plus longs (`electron/main.cjs`, `src/lib/backup.ts`, `src/components/ProductForm.tsx`).

## Écarté

- **Vente en ligne (Leboncoin, Facebook, site marchand)** : Stockat est un logiciel indépendant, prévu pour beaucoup de boutiques différentes et pour fonctionner sans service extérieur. On ne le relie donc pas à une plateforme de vente.
