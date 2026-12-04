# TVA par article — design

Date : 2026-12-04 · Branche : `feat/livre-des-recettes` (part de la 1.5.0)

## Intention

Une boutique au régime de la TVA sur la marge (biens d'occasion achetés à des particuliers) achète parfois un meuble **neuf à un professionnel**, avec une facture qui porte de la TVA. Ce meuble ne peut pas être vendu sous le régime de la marge : il se vend avec la TVA normale, sur tout le prix. Aujourd'hui Stockat applique un seul régime à toute la boutique, donc ce cas est impossible à traiter correctement (bon de vente, marge, TVA due).

Le gérant a choisi un **taux et un régime par article** plutôt qu'une simple case « TVA normale ».

## Objectifs

- Sur la fiche article, choisir comment l'article est taxé à la vente : « comme la boutique » (défaut), un taux précis, ou (si la boutique est au régime de la marge) « régime de la marge ».
- Chaque ligne de vente fige le taux et le régime appliqués au moment de la vente.
- Bon de vente mixte correct : lignes au régime de la marge sans TVA, lignes à TVA normale avec HT et TVA par taux.
- Marge et CA justes : la « TVA due sur la marge » ne porte que sur les lignes au régime de la marge ; les lignes à TVA normale ont une TVA collectée sur tout le prix et une marge calculée en HT.
- Le prix d'achat reste saisi **TTC** (choix du gérant) ; pour une ligne à TVA normale d'une boutique au régime de la marge, l'appli retire la TVA au taux de l'article pour calculer la marge HT.

## Non-objectifs

- Pas de TVA par catégorie (un même type de meuble peut venir d'un particulier ou d'un pro).
- Pas de taux différent pour la livraison : elle reste au taux de la boutique.
- Pas de changement pour le dépôt-vente : la commission reste au taux de la boutique, au régime normal.
- Pas de déclaration de TVA ni d'export comptable nouveau.

## Anti-objectifs (échec même si « ça marche »)

- Changer les chiffres d'une boutique qui ne touche à rien : une fiche sans choix (« comme la boutique ») doit donner exactement les mêmes bons, marges et CA qu'aujourd'hui, ventes anciennes comprises.
- Afficher de la TVA sur une ligne au régime de la marge (interdit).
- Perdre ou réécrire des ventes existantes, ou casser la restauration d'une ancienne sauvegarde.

## Contraintes

- Pas de nouvelle version de base : les nouveaux champs ne sont pas indexés (règle du projet : seuls les index imposent `this.version(n)`).
- Sauvegardes : les nouveaux champs sont optionnels et validés à la restauration ; les sauvegardes v2 à v5 restent restaurables.
- Logique dans `src/lib/` avec tests ; textes visibles en français.
- Version 1.5.0 pas encore publiée : l'entrée va dans le paragraphe 1.5.0 du `CHANGELOG.md`.

## Approches envisagées

1. **Case « Vendu avec TVA normale » sur la fiche** — toujours au taux de la boutique. Simple, mais un seul taux possible.
2. **Taux et régime par article (choisie par le gérant)** — un choix sur la fiche : « comme la boutique », « régime de la marge », 20 %, 10 %, 5,5 %, 2,1 %, 0 %. Plus général ; demande un bon et un CA ventilés par taux.
3. **Par catégorie** — écartée : la catégorie ne dit pas d'où vient le meuble.

## Ce qui est décidé

### Données

- `Product.vatRate?: number` — taux propre à l'article ; absent = taux de la boutique.
- `Product.vatScheme?: "marge" | "normale"` — régime propre ; absent = suit la boutique (`Settings.vatMarginScheme`).
  - Sur la fiche, un seul sélecteur « TVA à la vente » produit ces deux champs :
    - « Comme la boutique » → aucun des deux ;
    - « Régime de la marge » → `vatScheme: "marge"`, pas de taux (le taux de la boutique sert à calculer la TVA due sur la marge) — proposé seulement si la boutique est au régime de la marge ;
    - « TVA normale 20 % / 10 % / 5,5 % / 2,1 % / 0 % » → `vatScheme: "normale"`, `vatRate` choisi.
  - Si la boutique n'est pas au régime de la marge, seuls « Comme la boutique » et les taux apparaissent.
- `Movement.vatScheme?: "marge" | "normale"` — figé sur chaque ligne de vente (dans `sales.ts` et `saveMovement`), avec `vatRate` qui prend le taux de l'article s'il en a un.
  - Une ligne **sans** `vatScheme` (ventes anciennes) garde le comportement actuel : elle suit le réglage de la boutique, lu au moment de l'affichage.
  - Règle de lecture unique, une fonction dans `src/lib/vat.ts` : `lineScheme(move, settings): "marge" | "normale" | "franchise"` (franchise si `vatExempt` ou taux 0 au sens actuel de `receiptNotes`).

### Vente

- Le taux et le régime de la ligne viennent de l'article au moment de la vente ; les modifier plus tard ne change pas les ventes passées.
- La livraison reste au taux de la boutique (aujourd'hui `settlement.ts` prend le taux de la première ligne : il faut passer au taux de la boutique, sinon une vente mixte taxerait la livraison au mauvais taux).
- Dépôt-vente : les lignes consignées ignorent le taux et le régime de l'article (taux de la boutique, régime normal pour la commission), comme aujourd'hui.

### Bon de vente

- `receiptNotes` travaille ligne par ligne :
  - mention « Biens d'occasion » si au moins une ligne est au régime de la marge ;
  - mention franchise inchangée ;
  - si toutes les lignes sont au régime de la marge : rien ne change (pas de HT/TVA).
- Bon mixte : les totaux montrent « dont TVA x % » pour chaque taux des lignes à TVA normale (et la livraison), calculés **uniquement** sur ces lignes ; les lignes au régime de la marge n'apparaissent dans aucune ligne de TVA. Total TTC général inchangé.
- Sur chaque ligne à TVA normale d'un bon mixte, une petite mention « TVA x % » sous la désignation (comme la mention « dépôt-vente ») pour que le client voie quelles lignes portent la TVA.
- Bon sans ligne au régime de la marge : HT / TVA par taux / TTC (aujourd'hui un seul taux : on passe à une ligne de TVA par taux distinct).

### Marge et CA

- `saleMargins` :
  - ligne au régime de la marge : inchangé ;
  - ligne à TVA normale **dans une boutique au régime de la marge** : coût HT = coût TTC × 100 / (100 + taux de la ligne) ; `ht` = vente HT − coût HT ; `vatDueOnMargin` = 0 ; `vatOnMargin` (marge nette) = `ht` ; `ttc` = vente TTC − coût TTC (inchangé) ;
  - boutique au régime normal : inchangé (le prix d'achat est lu tel que saisi, comme aujourd'hui), même si l'article a son propre taux — seul le taux de vente change.
- CA (`CaView`) et tableau de bord : la TVA affichée devient la **TVA collectée** sur les lignes à TVA normale (et la livraison), ventilée par taux s'il y en a plusieurs ; sous le régime de la marge, la « TVA due sur la marge » reste à part et ne compte que les lignes au régime de la marge.
  - Pour une boutique au régime normal sans taux par article : mêmes chiffres qu'aujourd'hui.

### Fiche article et listes

- `ProductForm` : le sélecteur « TVA à la vente » près du prix de vente ; une ligne d'aide sous le prix d'achat quand la TVA est normale dans une boutique au régime de la marge : « Saisissez le prix TTC de la facture ; la TVA récupérable est retirée pour la marge. »
- Le prix de vente reste saisi comme aujourd'hui (TTC ou HT selon le réglage de la boutique), mais au taux de l'article ; les étiquettes (`LabelsPrint`) et `SaleForm` calculent le TTC au taux de l'article.
- Export Excel des articles : une colonne « TVA » (« Boutique », « Marge » ou « 20 % »…). Import : colonne facultative, lue si présente, ignorée si inconnue.

### Sauvegardes

- `backup.ts` accepte `vatRate` (nombre ≥ 0) et `vatScheme` (« marge » / « normale ») sur les articles, et `vatScheme` sur les mouvements ; refuse toute autre valeur.
- Les anciennes sauvegardes n'ont pas ces champs : elles se restaurent comme avant.

## Précisions après relecture (choix de l'assistant, à valider)

1. **Toute nouvelle vente fige son régime**, y compris pour un article « comme la boutique » (on fige alors le régime de la boutique au moment de la vente). Seules les lignes anciennes, sans champ, suivent le réglage lu à l'affichage. Un bon déjà imprimé ne change plus si la boutique change de régime.
2. **Boutique en franchise** (`vatExempt`) : le sélecteur « TVA à la vente » est masqué. Un taux déjà enregistré sur un article est ignoré tant que la franchise est active.
3. **Mention franchise** (art. 293 B) : seulement si la boutique est en franchise ou si **toutes** les lignes sont à 0 %, comme aujourd'hui. Une ligne « TVA normale 0 % » dans un bon mixte s'affiche « TVA 0 % », sans mention de franchise.
4. **Lignes en dépôt-vente** : elles suivent toujours le régime de la boutique, comme aujourd'hui. Dans une boutique au régime de la marge, elles comptent donc comme lignes « marge » : pas de TVA affichée.
5. **Livraison** : toujours au taux de la boutique, en TVA normale (c'est une prestation). Sa TVA apparaît dans les totaux dès que le bon affiche une ventilation de TVA, donc sur les bons mixtes. Sur un bon tout-marge, rien ne change. Dans le CA, sa TVA compte dans la TVA collectée.
6. **Coût ramené en HT** : seul le prix d'achat (`purchaseUnitCostCents`) est ramené en HT. La restauration reste telle quelle. `saleMargins` lit ces deux parts sur le mouvement. Pour une ligne ancienne qui n'a que `unitCostCents`, tout le coût est traité comme prix d'achat.
7. **Lots** : rien de spécial. Le prix réparti est un prix d'achat TTC comme un autre, et un lot peut mélanger des articles de régimes différents, chacun avec son propre réglage.
8. **Réservations** : le taux et le régime sont lus au moment où la réservation devient une vente, comme pour une vente directe.

## Laissé au constructeur

- Les noms exacts des petites fonctions et la répartition entre `vat.ts`, `receipt.ts`, `margin.ts`.
- La mise en page exacte des totaux du bon mixte (dans le style actuel de `ReceiptPrint`).
- La présentation de la ventilation par taux dans le CA.

## Tests attendus

- `vat.test.ts` : `lineScheme` pour ligne ancienne (sans champ) dans boutique marge / normale / franchise, et ligne figée.
- `receipt.test.ts` : bon tout-marge (inchangé), bon mixte (mention + TVA seulement sur la ligne normale), deux taux.
- `margin.test.ts` : ligne normale dans boutique marge (coût HT, TVA due 0), boutique normale inchangée.
- `sales.test.ts` (ou équivalent) : la ligne fige le taux et le régime de l'article ; ligne consignée ignore le taux de l'article ; livraison au taux de la boutique.
- `backup.test.ts` : champs valides restaurés, valeur invalide refusée, ancienne sauvegarde sans champ OK.
- Excel : export de la colonne, import avec et sans colonne.
