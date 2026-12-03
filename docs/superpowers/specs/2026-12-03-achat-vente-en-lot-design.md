# Achat et vente en lot

## Intention
Les brocanteurs et les boutiques d'occasion achètent souvent plusieurs objets pour un seul prix (débarras, succession), et vendent parfois plusieurs objets pour un prix global (« les 4 chaises pour 100 € »). Aujourd'hui Stockat demande un prix par objet : il faut inventer chaque prix à la main et ressaisir le vendeur et sa pièce d'identité pour chaque objet.

Le but : saisir un lot en une fois, avec un prix global réparti automatiquement, sans rien changer au reste de l'appli (registre, livre des recettes, marges).

## Objectifs
- **Achat en lot** : un seul formulaire pour le vendeur, sa pièce d'identité, la date, le règlement, le prix total et la liste des objets. Stockat crée une fiche article et un achat par objet.
- **Vente en lot** : dans la fenêtre Vendre, un prix global pour les articles choisis, réparti entre eux. Un seul bon de vente est créé.
- La répartition se fait selon les prix de vente prévus, ou à parts égales s'il n'y en a pas. Chaque part reste modifiable avant d'enregistrer, et le total tombe juste au centime.

## Non-objectifs
- Un lot trié sur plusieurs jours (lot ouvert auquel on ajoute des objets). Un objet découvert plus tard s'ajoute par un achat normal.
- Le suivi de la rentabilité d'un lot.
- Une fiche « lot » à part dans la base.

## Anti-objectifs
- Une migration de la base, ou une donnée existante modifiée.
- Un registre des achats moins précis qu'avant : chaque objet garde sa propre ligne et son propre numéro.

## Contraintes
- Règles du projet : logique dans `src/lib/` avec tests, textes en français, anciennes sauvegardes restaurables.
- Un achat d'aujourd'hui est un `Movement` `entree`/`achat`, avec `registerNumber`, `sellerId`, `paymentMethod` et `party`. Il est créé soit par `ProductForm` (fiche + achat), soit par `saveMovement`.
- Une vente groupée existe déjà : `saveSale` reçoit plusieurs lignes, chacune avec son `unitPrice`.

## Approches envisagées
1. **Le lot comme simple étiquette (choisie par l'utilisateur).** Un champ facultatif `lotId` sur les achats d'un même lot, sans index et donc sans nouvelle version de la base. La vente en lot est une vente groupée existante dont les prix par ligne viennent de la répartition.
2. **Le lot comme fiche à part** (nouvelle table, DB v8). Elle n'est utile que pour suivre un lot comme un objet en soi. Écartée pour l'instant ; elle pourra être ajoutée plus tard par-dessus la première approche.

## Conception

### Répartition (`src/lib/lots.ts`, pur, testé)
- `splitTotal(totalCents, weights)` répartit un total en centimes selon des poids : les prix de vente prévus, ou tous égaux si tous sont nuls. La méthode du plus grand reste fait tomber la somme exactement sur le total.
- Une part modifiée à la main est gardée telle quelle. Le formulaire affiche l'écart entre la somme des parts et le total, et refuse d'enregistrer tant qu'il n'est pas nul.

### Achat en lot
- Un bouton « Achat en lot » à côté du bouton « Achat ».
- Le formulaire contient :
  - le vendeur (nom, adresse), sa pièce d'identité, la date, le règlement et le prix total payé ;
  - une ligne par objet : nom, catégorie, prix de vente prévu et quantité (1 par défaut) ;
  - la part du prix d'achat de chaque ligne, calculée en direct et modifiable.
- Enregistrer crée, dans **une seule transaction**, une fiche article par ligne avec sa référence automatique, comme aujourd'hui. Chaque fiche a son achat avec sa part comme prix d'achat, son propre `registerNumber` et le même `lotId`. Le vendeur et la pièce d'identité sont recopiés sur chaque achat.
- Une ligne de quantité > 1 donne un achat de cette quantité, au prix unitaire = part / quantité.

### Registre des achats
- Une ligne par objet, comme aujourd'hui. Sa description porte en plus « Lot du JJ/MM/AAAA : n objets, X € au total ». Le nombre d'objets et le total sont calculés depuis les achats qui partagent le même `lotId`.

### Vente en lot
- Dans la fenêtre Vendre, une case « Prix global pour ces articles ». Cochée, elle fait apparaître un seul champ de montant. Les prix ligne par ligne sont alors calculés par `splitTotal`, au prorata des prix de vente des articles, et restent modifiables.
- Rien ne change à l'enregistrement : `saveSale` reçoit les prix calculés. Le bon de vente montre chaque article avec sa part.

### Sauvegardes
- `lotId` est un champ de plus sur l'achat. Il est gardé tel quel dans les sauvegardes, sans changer de format. Une ancienne sauvegarde n'en a pas, et c'est normal.

## Laissé au constructeur
- Mise en page exacte des formulaires, textes d'aide courts en français.
- Découpage des composants et noms des fonctions.
