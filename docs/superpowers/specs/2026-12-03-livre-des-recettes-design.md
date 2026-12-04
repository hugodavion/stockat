# Ventes inaltérables et livre des recettes

## Intention
Stockat vise les micro-entreprises. Une micro-entreprise doit tenir un **livre des recettes** : la liste dans l'ordre de tout l'argent encaissé, avec la date, le montant, le mode de paiement et la pièce justificative (le bon de vente). Aujourd'hui Stockat n'en a pas. Une vente peut aussi disparaître sans laisser de trace (« Tout supprimer », restauration d'une sauvegarde), et rien ne fige les totaux d'une journée passée.

Le but : un livre des recettes tenu tout seul, des journées passées qui ne bougent plus, et une copie sur disque qui révèle toute modification. Le tout **sans aucune étape de plus** pour la commerçante.

## Objectifs
- Livre des recettes automatique, consultable, imprimable et exportable.
- Clôture automatique de chaque journée **vieille de plus de 7 jours** : totaux figés (nombre de ventes, total, détail par mode de paiement, total cumulé depuis le début).
- Une journée clôturée ne change plus. Une annulation ou une correction apparaît comme une ligne négative à la date où elle est faite.
- Archive CSV avec empreintes chaînées sur disque, jamais supprimée par Stockat, comme le registre des achats.

## Non-objectifs
- Certification NF525 / logiciel de caisse certifié (non requis pour la cible micro-entreprise).
- Comptage de la caisse, écart de caisse, ticket Z imprimé.
- Journal technique des événements (connexions, réglages…).

## Anti-objectifs (échec même si « ça marche »)
- Demander une action quotidienne à la commerçante.
- Bloquer une vente au comptoir à cause d'une clôture.
- Perdre ou modifier une vente déjà enregistrée chez une cliente lors de la migration.

## Contraintes
- Règles du projet : nouvelle version de base (v7) avec migration et test, anciennes sauvegardes restaurables, logique dans `src/lib/` avec tests, textes en français.
- Deux chemins créent des ventes : `saveSale` (`src/lib/sales.ts`) et `saveMovement` (vente simple, `src/lib/movements.ts`). Les annulations : `voidSale` et `voidMovement`, plus la correction (`editingId`) qui annule puis recrée.
- Les acomptes sont pris à la réservation (`Reservation.depositCents`, `depositPaymentMethod`) et déduits à la vente (`settlementOf`).

## Approches envisagées
1. **Livre calculé à la volée + clôtures stockées (choisie).** Les lignes du livre sont calculées à partir des ventes, annulations et acomptes. Les clôtures sont des enregistrements figés (nouvelle table) avec empreinte chaînée. Peu de données en plus, et le livre reste cohérent avec le reste de l'appli.
2. **Journal d'écritures séparé, rempli à chaque encaissement.** C'est le plus « comptable », mais il double les données et risque de diverger des ventes. Il faudrait aussi reconstruire l'historique des clientes existantes. Écarté.
3. **Archive CSV seule, sans clôture en base.** C'est simple, mais rien n'empêche alors de modifier une journée passée dans l'appli. Écarté.

Choix validé avec l'utilisateur : clôture **automatique** (pas de bouton à cliquer), mais **désactivée par défaut** et activable dans les Réglages (voir « Activation »).

## Conception

### Activation (décidé avec l'utilisateur)
- Certaines boutiques se servent de Stockat surtout pour le stock et doivent pouvoir corriger après coup une vente ou un meuble ancien. La clôture n'est donc **pas imposée**.
- Réglage « Figer les journées de plus de 7 jours » (`Settings.closeDays`), **désactivé par défaut**, y compris pour les boutiques qui mettent à jour.
- Toujours actifs, car ils ne bloquent rien : le livre des recettes (onglet, impression, export) et son archive CSV sur disque.
- Seulement quand le réglage est activé : la création des clôtures, la vente datée d'une journée clôturée reportée à aujourd'hui, le refus de modifier un acompte d'une journée clôturée, et la ligne « Journées clôturées jusqu'au … ».
- À l'activation, la première clôture rattrape tout l'historique. À la désactivation, les clôtures déjà faites restent (rien n'est effacé), mais il n'en est plus créé et plus rien n'est reporté ni refusé. Le texte d'aide du réglage le dit.

### Lignes du livre (`src/lib/receiptsBook.ts`, pur, testé)
Une ligne par encaissement ou annulation, dans l'ordre chronologique :
- **Vente** : date de la vente, n° du bon, client (si connu), libellé « Vente » + désignations courtes, montant encaissé à cette date = total TTC (livraison comprise) **moins l'acompte déjà reçu**, mode de paiement de la vente.
- **Acompte** : date de création de la réservation, « Acompte réservation » + article, montant de l'acompte, son mode de paiement.
- **Annulation** : date de l'annulation (`voidedAt`), « Annulation du bon INV-… », montant négatif du montant de la vente, même mode de paiement.
- Une vente annulée garde sa ligne d'origine (non barrée dans le livre : l'argent a bien été encaissé ce jour-là). L'annulation est une ligne de plus.
- Totaux par jour, par mois et par année ; total par mode de paiement.

*Mes choix (à vérifier en lisant) :* l'acompte d'une réservation annulée reste une recette, car il n'y a pas de remboursement tracé aujourd'hui. Une vente simple faite depuis la fenêtre « Vente » (`saveMovement`) est traitée comme une vente d'une ligne, avec son n° de bon.

### Clôtures (`closures`, base v7)
- Enregistrement par journée passée ayant eu au moins une ligne : `{ id: "AAAA-MM-JJ", day, count, totalCents, byPayment: {especes: …, carte: …}, cumulativeCents, firstLine, lastLine, hash, previousHash, createdAt }`.
- `hash` = SHA-256 de (hash précédent + contenu de la clôture) : modifier une clôture se voit.
- **Quand** : au démarrage de Stockat et après chaque sauvegarde automatique, Stockat clôture, dans l'ordre, toutes les journées qui ont **plus de 7 jours** et ne le sont pas encore. Aucune action de l'utilisatrice.
- **Pourquoi 7 jours** (décidé avec l'utilisateur) : une commerçante qui note ses ventes sur papier (salon, samedi chargé) doit pouvoir les saisir quelques jours plus tard à la bonne date. Aucune règle n'impose une clôture le soir même à une micro-entreprise.
- La v7 crée la table. La première clôture rattrape tout l'historique existant, jour par jour. Aucune vente existante n'est modifiée.

### Ce qui devient impossible
- Enregistrer une vente (ou un acompte) **datée d'une journée déjà clôturée** (plus de 7 jours). Le message dit : « Cette journée est clôturée (plus de 7 jours). La vente est enregistrée à la date d'aujourd'hui. » Aucun blocage au comptoir. Une vente datée des 7 derniers jours s'enregistre normalement à sa date.
- Annuler reste possible à tout moment. L'annulation compte **le jour où elle est faite** (ligne négative), jamais dans la journée de la vente. Cette règle vaut pour toutes les annulations, pas seulement celles de journées clôturées : le livre suit l'ordre réel des encaissements.
- La page Chiffre d'affaires existante ne change pas (elle continue de raisonner en ventes). Seul le livre des recettes raisonne en encaissements.

### Page « Livre des recettes »
- Onglet dans la page **Chiffre d'affaires** (pas de nouvelle entrée dans le menu) : liste filtrée par mois, totaux, boutons « Imprimer » et « Exporter Excel » (même mécanique que le registre).
- Petite ligne : « Journées clôturées jusqu'au JJ/MM/AAAA. Les totaux de ces journées ne peuvent plus changer. »

### Archive sur disque
- `<sauvegardes>/recettes/` : `livre-des-recettes.csv` (courant), `livre-des-recettes-AAAA-MM.csv` (un par mois), `clotures.csv`, et une copie datée avant tout effacement ou toute restauration. Empreintes chaînées, comme le registre des achats. Stockat ne supprime jamais ces fichiers.
- Réutiliser le mécanisme du registre : généraliser `registerArchive.ts` (CSV + chaîne) et `registerArchiveFiles.cjs` (dossier, noms de fichiers) plutôt que les copier.

### Sauvegardes
- Les clôtures sont incluses dans les sauvegardes JSON. Une ancienne sauvegarde (sans clôtures) se restaure normalement : les clôtures sont recalculées au démarrage suivant.
- Avant « Tout supprimer » ou une restauration : archive des recettes datée, en plus de celle du registre (déjà en place).

## Choix faits par Claude (relecture)
- Une « journée » est la date locale de l'ordinateur.
- Les sauvegardes JSON passent au format 6 (avec `closures` facultatif). Les formats 2 à 5 restent acceptés.
- Après la restauration d'une sauvegarde plus ancienne, les clôtures sont celles de la sauvegarde. Les journées suivantes sont reclôturées au démarrage, et l'archive datée prise avant la restauration garde la trace de l'état précédent.
- Les clôtures se font aussi dans la version navigateur (au démarrage, dans `InventoryProvider`), pas seulement dans l'appli Windows. L'archive sur disque n'existe que dans l'appli Windows.

## Laissé au constructeur
- Format exact des colonnes CSV, mise en page de l'onglet, textes d'aide (en français, courts).
- Découpage en fichiers et noms des fonctions.
