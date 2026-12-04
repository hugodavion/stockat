# Dépôt-vente

## Intention
Certaines boutiques vendent des meubles qui ne leur appartiennent pas. Un particulier, le déposant, laisse un meuble en boutique. La boutique le vend pour lui, garde une commission et lui reverse le reste. Aujourd'hui Stockat suppose que tout meuble en stock a été acheté par la boutique. Un meuble en dépôt fausse donc la marge, la valeur du stock et le chiffre d'affaires, et rien ne dit ce qu'il faut reverser à qui.

La fonction sera peu utilisée. Elle doit rester invisible pour les boutiques qui ne s'en servent pas.

## Objectifs
- Un réglage « Dépôt-vente », désactivé par défaut. Activé, il affiche un onglet « Dépôt-vente » juste au-dessus de « Réglages ».
- Enregistrer un dépôt : un déposant, sa pièce d'identité, la date, la fin du contrat et un ou plusieurs meubles. Chaque meuble a son prix de vente et une commission (un pourcentage ou un net promis au déposant). Chaque meuble devient une fiche article marquée « Dépôt ».
- Vendre un meuble en dépôt avec la fenêtre Vendre habituelle. Le client paie le prix entier.
- La recette de la boutique est la **commission** (décision de l'utilisateur). C'est ce qui compte dans le livre des recettes, le chiffre d'affaires et la marge.
- L'onglet suit chaque meuble par déposant : en dépôt, vendu et à reverser, reversé, rendu. Deux actions : « Reverser » enregistre le paiement au déposant, « Rendre » sort du stock un invendu repris par le déposant.
- Imprimer le bon de dépôt, à faire signer à la remise, et un relevé pour le déposant (ce qui est vendu, ce qui est dû, ce qui est déjà payé).

## Non-objectifs
- Plusieurs reversements partiels pour un même meuble.
- Les relances automatiques à la fin du contrat. L'onglet signale seulement les contrats échus.
- Un calcul de TVA propre au régime de la marge sur les meubles en dépôt.

## Anti-objectifs
- Une migration de la base ou une donnée existante modifiée.
- Un changement visible pour une boutique qui n'active pas le réglage.
- Une recette comptée deux fois, ou un meuble en dépôt compté dans la valeur du stock ou dans les achats.

## Contraintes
- Règles du projet : logique dans `src/lib/` avec tests, textes en français, anciennes sauvegardes restaurables, numéro de version et `CHANGELOG.md` (tout part dans la 1.5.0).
- Registre des objets mobiliers : les objets reçus en dépôt pour être vendus y sont inscrits, avec l'identité du déposant, comme un achat. Chaque meuble déposé a son propre numéro, dans la même suite que les achats (comme pour un lot).
- Le stock se calcule à partir des mouvements (`stockOf`). Un achat est un mouvement `entree`/`achat` avec `registerNumber`, `sellerId` et `party`.
- La saisie « Achat en lot » (`LotPurchaseForm`, `saveLotPurchase`) montre déjà comment créer plusieurs fiches et leurs mouvements en une seule transaction.

## Approches envisagées
1. **Le dépôt comme informations sur la fiche article (choisie par l'utilisateur).** Un champ facultatif `consignment` sur `Product`, plus une copie de la commission sur la vente. Pas d'index, donc pas de nouvelle version de la base ni de nouveau format de sauvegarde. Limite acceptée : un seul dépôt et un seul reversement par fiche.
2. **Une table « dépôts » à part** (DB v8 et migration). Elle permet un historique complet et plusieurs reversements, mais c'est trop lourd pour une fonction rare.
3. **Un stock séparé** avec ses propres articles. Écarté, car il faudrait dupliquer la vente, les étiquettes et la recherche.

## Conception

### Données
- `Settings.consignment?: boolean` active l'onglet et les entrées de saisie. C'est un affichage : un meuble déjà en dépôt reste traité comme tel même si le réglage est désactivé ensuite.
- `PartyKind` reçoit `"deposant"`. Les déposants s'affichent dans « Clients et fournisseurs » avec leur pièce d'identité (`identity`). Aujourd'hui `ClientsView` ne montre ces champs que pour un fournisseur : il les montre aussi pour un déposant.
- `Product.consignment?` :
  - `partyId` : le déposant ;
  - `commissionPercent?` ou `netCents?` : exactement l'un des deux ;
  - `netGuaranteed?` : avec un net promis seulement, ce qui a été convenu avec le déposant si le meuble part moins cher que prévu (voir « Prix de vente différent du prix prévu ») ;
  - `endDate?` : la fin du contrat ;
  - `paidAt?`, `paidCents?`, `paidMethod?` : le reversement ;
  - `returnedAt?` : le retour au déposant.
- Une fiche en dépôt contient toujours un seul meuble (quantité 1). Plusieurs objets que le déposant vend ensemble font une seule ligne (« lot de 4 chaises »). *(Choix pris dans le design : un seul reversement et un seul retour par fiche.)*
- Le dépôt d'un meuble est un mouvement `entree` de motif `"depot"` (nouvelle valeur de `MovementReason`). Il porte un `registerNumber`, `sellerId`, `party`, `partyId` et `unitPrice` = 0, et il fait entrer le meuble dans le stock. Les meubles d'un même dépôt partagent un `depositId`, sur le modèle de `lotId`.
- Le retour d'un invendu est un mouvement `sortie` de motif `"restitution"` (nouvelle valeur).
- La vente d'un meuble en dépôt garde sur son mouvement `consignmentCommissionCents`, la commission TTC, calculée au moment de la vente à partir du prix réellement payé (prix tapé à la main ou part d'un prix global). Changer la commission plus tard ne change pas une vente déjà faite.

### Prix de vente différent du prix prévu (décision de l'utilisateur : les deux, au choix)
- **Commission en pourcentage** : elle porte toujours sur le prix payé. À 30 %, un meuble vendu 250 € au lieu de 300 € laisse 175 € au déposant et 75 € à la boutique.
- **Net promis, remise partagée** (`netGuaranteed` faux, par défaut) : commission = prix payé − net, jamais négative. Si le prix tombe sous le net, la boutique ne touche rien et le déposant reçoit le prix payé.
- **Net promis garanti** (`netGuaranteed` vrai) : le déposant reçoit toujours le net. La commission = prix payé − net peut être négative ; la marge et la recette la montrent telle quelle.
- La fenêtre Vendre avertit quand le prix d'un meuble en dépôt tombe sous son net promis, en disant qui supporte la différence.
- Ce choix est saisi au dépôt, imprimé sur le bon de dépôt et repris sur le relevé du déposant.

### Calculs (`src/lib/consignment.ts`, pur, testé)
- La commission d'une vente, le montant dû au déposant, et l'état d'un meuble (en dépôt, vendu et à reverser, reversé, rendu, contrat échu).
- Partout où une vente compte comme recette ou comme marge, une vente en dépôt compte pour sa commission :
  - livre des recettes : la ligne de vente compte la commission à la place du prix de l'article. La livraison et l'acompte ne changent pas ;
  - chiffre d'affaires : la commission ;
  - marge : la commission, sans coût d'achat. Les vues hors taxe de la marge divisent la commission par (1 + taux de TVA), comme pour une vente ; une boutique en franchise de TVA garde le montant tel quel. *(Choix pris dans le design.)*
- Acompte d'une réservation sur un meuble en dépôt : l'acompte reste compté en entier le jour où il est reçu, comme aujourd'hui. La ligne de vente vaut alors commission + livraison − acompte et peut être négative. C'est rare, et le total reste juste. *(Choix pris dans le design.)*
- Annulation d'une vente en dépôt : si le déposant n'est pas encore payé, le meuble redevient « en dépôt ». S'il est déjà payé, l'annulation est refusée avec un message qui demande d'annuler d'abord le reversement ; l'onglet permet d'annuler un reversement. *(Choix pris dans le design.)*
- Valeur du stock et achats du registre ou des statistiques : les meubles en dépôt n'y comptent pas.
- Registre des achats : un dépôt y figure avec son numéro et la mention « Dépôt-vente », sans prix d'achat. Le net promis ou la commission vont dans la description. Pour cela, le filtre des achats du registre (`isPurchase` dans `purchaseRegister.ts`, utilisé aussi par `nextRegisterNumber`, la migration v6, la restauration et l'archive CSV) inclut les mouvements `entree`/`depot`. Un test vérifie que la numérotation des anciennes données ne change pas.

### Écrans
- Réglages : la case « Dépôt-vente », avec une ligne d'aide.
- Onglet « Dépôt-vente » (visible seulement si le réglage est actif) :
  - un bouton « Nouveau dépôt » : déposant, pièce d'identité, date, fin du contrat, puis une ligne par meuble avec nom, catégorie, prix de vente, et commission en % ou net. Le formulaire reprend la présentation de l'achat en lot ;
  - la liste par déposant, avec l'état de chaque meuble, le montant dû et les contrats échus signalés ;
  - les actions « Reverser » (montant proposé = dû, mode de paiement) et « Rendre » ;
  - l'impression du bon de dépôt et du relevé du déposant.
- Articles : un badge « Dépôt » sur la fiche et dans la liste. La fiche montre le déposant et la commission.
- Bon de vente au client : prix entier, avec la mention « Article vendu en dépôt-vente ».

### Sauvegardes
- Les nouveaux champs et les nouvelles valeurs de motif et de type de partenaire passent tels quels dans les sauvegardes. Le format de sauvegarde ne change pas. La validation de la restauration (`backup.ts`, liste des motifs par type) accepte `depot` et `restitution`, et le type de partenaire `deposant`. Une ancienne sauvegarde n'a aucun dépôt, et c'est normal.
- Conséquence acceptée : une sauvegarde 1.5 qui contient des dépôts ne se restaure pas dans une version plus ancienne de Stockat.

## Laissé au constructeur
- La mise en page des écrans et des documents imprimés, et les textes d'aide courts.
- Le découpage des composants et les noms des fonctions.
- L'arrondi au centime de la commission en pourcentage (arrondi au plus proche).
