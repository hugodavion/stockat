# Paiement avec plusieurs moyens — design (court)

Date : 2026-12-04 · Branche : `feat/livre-des-recettes` (part de la 1.5.0)

## Intention

Un client paie souvent une partie en espèces et le reste par carte. Aujourd'hui une vente n'a qu'un moyen de paiement, donc le livre des recettes range tout sous un seul moyen et les totaux par moyen sont faux. On ajoute une **option facultative** pour répartir un encaissement du jour entre plusieurs moyens.

## Objectifs / non-objectifs

- Objectif : répartir ce qui est encaissé au comptoir (total − acompte) entre plusieurs moyens, le même jour ; bon, livre des recettes, export Excel et sauvegardes justes.
- Non-objectif : paiement en plusieurs fois (reste à payer plus tard) — écarté par le gérant.
- Anti-objectif : changer quoi que ce soit pour une vente à un seul moyen (écran, bon, livre, journées figées, chiffres) ou toucher aux ventes existantes.

## Approches

1. **Liste `payments` sur la vente (choisie)** : champ facultatif, non indexé ; `paymentMethod` garde le moyen du plus gros montant. Pas de nouvelle version de base, pas de conversion.
2. Table des paiements séparée : base du paiement en plusieurs fois, mais nouvelle version de base et conversion de toutes les ventes — écartée (risque inutile).
3. Moyen « Plusieurs » : illisible pour les anciennes versions et casse la répartition du livre — écartée.

## Ce qui est décidé

- **Données** : `Sale.payments?: { method: PaymentMethod; amountCents: number; reference?: string }[]`, présent seulement pour une vente partagée (au moins 2 parts). Chaque montant > 0, moyen ≠ « non renseigné », somme = montant encaissé (total TTC + livraison − acompte). `paymentMethod` = moyen de la plus grosse part (la première en cas d'égalité) ; `paymentReference` vide.
- **Fenêtre Vendre** : sous « Paiement », lien « Payer avec plusieurs moyens », caché si le montant à encaisser est ≤ 0. Il ouvre deux lignes (moyen + montant), « Ajouter un moyen », « Retirer » sur chaque ligne au-delà de deux, et « Un seul moyen » pour revenir au menu habituel. La dernière ligne prend automatiquement le reste (non modifiable) ; un reste ≤ 0 bloque l'enregistrement avec un message clair. Champ de référence par ligne pour chèque et virement, comme aujourd'hui.
- **Bon de vente** : « Paiement : Espèces 200,00 € · Carte bancaire 300,00 € » (référence entre parenthèses si présente). Vente à un moyen : inchangé.
- **Livre des recettes** : une vente partagée donne une ligne par part (identifiant `vente:<saleId>:<n>`, libellé de la vente suivi de « (1/2) »…), et à l'annulation une ligne négative par part. Vente à un moyen : lignes et identifiants inchangés, donc journées figées et empreintes inchangées.
- **Export Excel** : colonne paiement des feuilles Ventes et Mouvements = « Espèces 200,00 + Carte 300,00 » pour une vente partagée ; inchangée sinon.
- **Sauvegardes** : `payments` validé à la restauration (tableau de 2 à 10 parts, moyen connu ≠ non renseigné, montant entier > 0) ; absent = comme avant.
- **Logique** dans `src/lib/payments.ts` (validation, répartition, libellé) avec tests ; `saveSale` refuse une répartition invalide.

## Laissé au constructeur

Noms des petites fonctions, mise en page des lignes dans la fenêtre Vendre (style des champs existants).
