# Historique des versions

## 1.1.3

- L'acompte d'une réservation est déduit du reste à encaisser. Il reste inscrit sur le bon et dans l'historique.
- Les frais de livraison entrent dans le total du bon et dans le chiffre d'affaires. Une vente annulée ne les compte plus.

## 1.1.2

- Vendre depuis une réservation reprend le client, la quantité et la réservation.
- Une vente partielle laisse le meuble réservé. Le stock réservé ne peut plus être vendu par le journal, et la marge inclut la restauration.

## 1.1.1

- Étiquettes sans code-barres. Le nom, le prix et la référence restent lisibles.

## 1.1.0

- Page téléphone sur le même Wi-Fi pour remplacer la photo d’un article pendant que Stockat est ouvert.
- L’installateur reconnaît Stockat déjà présent et propose la mise à jour. Le registre est conservé.

## 1.0.0-rc.2

- Ventes multi-articles sur un seul bon, avec paiement et livraison.
- Réservations client, échéance, acompte et conversion en vente.
- Achat d’un meuble et entrée de stock dans un seul parcours.
- Fiche meuble : dimensions, matière, époque, style, état, emplacement, provenance.
- Coûts de restauration intégrés à la marge.
- Inventaire guidé et étiquettes avec code-barres.
- Sauvegardes v4, restauration de la dernière copie, migrations v1 à v3 conservées.
- Préversion Windows publiée sur GitHub Releases.

## 1.0.0

- Stabilisation du stock et interdiction des sorties négatives.
- Coût, TVA, article, client et identité commerciale figés sur chaque vente.
- Bons de vente numérotés `INV-` et reproductibles après modification du catalogue.
- Annulation traçable des mouvements sans suppression de l'historique.
- Articles archivés conservés dans les chiffres et restaurables.
- Sauvegardes v3 validées, atomiques et compatibles avec les anciennes versions.
- Sauvegarde de sécurité avant restauration ou remise à zéro.
- Référence d'article saisie à la main, plus de code attribué automatiquement.
- Catalogue d'exemple retiré. Premier lancement : nom de la boutique, puis registre vide.
- Sécurisation de l'application Electron et amélioration de l'accessibilité.
- Ajout des tests automatisés et de la chaîne de contrôle avant livraison.
- Licence MIT et contrôles GitHub Actions sur clone neuf.
