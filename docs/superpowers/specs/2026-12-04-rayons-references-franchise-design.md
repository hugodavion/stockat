# Rayons, références, franchise et tableau des articles — design

Date : 2026-12-04 · Branche : `feat/livre-des-recettes` (part de la 1.5.0, pas encore publiée)

## Intention

Retours du principal client (petite boutique d'occasion, sans TVA) :

- il ne facture pas la TVA et veut que ses bons le disent, sans avoir à y penser à chaque fois ;
- ses bons doivent porter son numéro SIREN ;
- il veut parcourir son stock plus vite, en lignes plutôt qu'en cartes ;
- il numérote ses meubles « M » suivi d'un numéro ; après quelques jours sans saisie, il ne sait plus où il en est et risque de réutiliser un numéro ;
- il va faire du dépôt-vente de vêtements (« dressing ») en plus des meubles, et veut voir les deux séparément, confortablement ;
- l'onglet Dépôt-vente doit toujours être là.

Stockat sert à beaucoup de boutiques : tout reste générique (pas de « M » codé en dur, rayons modifiables).

## Objectifs

1. **Franchise de TVA renseignée une fois** : une question posée une seule fois à chaque boutique, réponse gardée, modifiable dans les Réglages. La mention « TVA non applicable, article 293 B du CGI » existe déjà sur les bons quand `vatExempt` est actif.
2. **SIREN sur les documents imprimés**, déduit du SIRET (ses 9 premiers chiffres) ou saisi seul.
3. **Vue tableau des articles**, au choix avec les cartes, choix mémorisé.
4. **Repères de référence** : proposer la suivante selon l'habitude réelle de la boutique, afficher la dernière utilisée, prévenir d'un doublon pendant la saisie.
5. **Rayons** : un niveau au-dessus des catégories (« Meubles », « Vêtements »…), utilisé pour filtrer les articles, séparer le dépôt-vente et suivre les références.
6. **Onglet Dépôt-vente permanent**.

## Non-objectifs

- Taille ou autres champs propres aux vêtements (plus tard ; les champs personnalisés existent déjà).
- Chiffre d'affaires ou statistiques par rayon.
- Relais colis (plus tard, projet à part).
- Facturation électronique, SIREN du client.

## Anti-objectifs (échec même si « ça marche »)

- Perdre ou réécrire une donnée : catégorie d'un article, ancienne vente, ancienne sauvegarde.
- Changer quoi que ce soit pour une boutique qui n'a qu'un rayon et ne touche à rien (hors l'onglet Dépôt-vente désormais visible et la question TVA posée une fois).
- Bloquer une saisie à cause du format d'une référence ou d'un SIRET : on aide et on prévient, on n'interdit que le doublon (déjà refusé aujourd'hui).

## Contraintes

- Pas de nouvelle `this.version(n)` : tous les nouveaux champs sont des réglages ou des champs non indexés (règle du projet : seuls les index l'imposent).
- Sauvegardes : nouveaux champs optionnels, validés à la restauration ; v2 à v5 restaurables.
- Logique dans `src/lib/` avec tests ; textes en français.
- Version : la 1.5.0 n'est pas publiée, les entrées vont dans son paragraphe du `CHANGELOG.md`.

## Approches (rayons)

1. **Le rayon est une propriété de la catégorie (choisie)** : un réglage range chaque catégorie dans un rayon ; un article appartient au rayon de sa catégorie. Rien à saisir en plus, pas d'incohérence possible, aucune donnée réécrite.
2. Un champ « rayon » sur chaque article : plus souple, mais un choix de plus par article et des incohérences possibles. Écartée.
3. Ajouter des catégories de vêtements à la liste plate : rien ne sépare proprement le dépôt-vente. Écartée.

## Ce qui est décidé

### 1. Franchise de TVA : une question, une fois

- Nouveau réglage `Settings.vatAsked?: 1` : la question a eu une réponse.
- **Premier lancement** (`Onboarding`) : sous le nom de la boutique, « Votre boutique facture-t-elle la TVA ? » avec trois choix : « Non, TVA non applicable (franchise) », « Oui, TVA normale », « Oui, régime de la marge (occasion) ». Le choix règle `vatExempt` / `vatMarginScheme` comme le fait déjà `VatForm`, et pose `vatAsked: 1`.
- **Boutiques déjà installées** : tant que `vatAsked` est absent, une carte sur le tableau de bord pose la même question avec les mêmes trois boutons, et un lien « Je verrai plus tard » qui la masque jusqu'au prochain démarrage. Répondre pose `vatAsked: 1`. Pré-sélection : la situation actuelle (si `vatExempt` est déjà actif, la carte n'apparaît pas et `vatAsked` est posé tout seul).
- Réglages › TVA inchangé : on peut toujours changer d'avis.
- Le choix « franchise » masque déjà le sélecteur « TVA à la vente » des fiches (existant).

### 2. SIREN

- Une fonction `legalIdLine(siret)` dans `src/lib` : chiffres seuls comptés (espaces ignorés).
  - 14 chiffres → « SIREN 123 456 789 · SIRET 123 456 789 00012 » ;
  - 9 chiffres → « SIREN 123 456 789 » ;
  - autre chose → « SIRET <tel que saisi> » (comportement actuel, rien n'est perdu).
- Utilisée partout où le SIRET est imprimé aujourd'hui : bon de vente (`ReceiptPrint`, avec le SIRET figé sur la vente), bon de dépôt (`DepositPrint`), livre des recettes, registre des achats.
- Réglages › Identité : le champ s'appelle « SIRET ou SIREN », avec une aide « 14 chiffres (SIRET) ou 9 chiffres (SIREN) » et un avertissement non bloquant si le nombre de chiffres n'est ni 9 ni 14.

### 3. Vue tableau des articles

- En haut de la page Articles, un bouton à deux positions « Cartes / Tableau ». Choix mémorisé dans un réglage `Settings.articlesView?: "cartes" | "tableau"` (absent = cartes).
- Le tableau reprend exactement les articles filtrés et triés de la vue cartes. Colonnes : Référence, Nom, Rayon (seulement s'il y a plus d'un rayon), Catégorie, État, Disponible, Prix d'achat, Prix de vente, actions (Vendre, Fiche, et le même menu « … » que la carte).
- Une ligne par article, lecture dense ; cliquer le nom ouvre la fiche comme sur la carte.
- Sur petit écran, le tableau défile horizontalement.

### 4. Rayons

- Nouveau réglage `Settings.categoryRayons?: Record<string, string>` : nom de catégorie → nom de rayon ; et `Settings.rayons?: string[]` : liste ordonnée des rayons. Absents = un seul rayon « Meubles » qui contient toutes les catégories.
- Fonctions dans `src/lib/rayons.ts` : `rayonList(settings)`, `rayonOf(category, settings)` (catégorie inconnue ou non rangée → premier rayon), `categoriesOf(rayon, settings, products)`.
- **Réglages › Catégories** : les catégories sont présentées par rayon ; chaque catégorie a un sélecteur de rayon ; on peut ajouter, renommer (le renommage ne touche que le réglage ; les articles gardent leur catégorie) et retirer un rayon vide. Un bouton « Ajouter le rayon Vêtements » crée le rayon avec les catégories Haut, Pantalon, Jupe, Robe, Veste / Manteau, Chaussures, Sac, Accessoire (ajoutées à la liste des catégories). Rien n'est ajouté tout seul aux boutiques existantes.
- Limites : 10 rayons, 40 caractères par nom.
- **Fiche article** : quand il y a plus d'un rayon, un sélecteur « Rayon » avant la catégorie ; la liste des catégories se limite au rayon choisi. Avec un seul rayon, rien ne change à l'écran.
- **Page Articles** : avec plus d'un rayon, une rangée de boutons « Tous · Meubles · Vêtements » (avec les nombres) au-dessus des filtres d'état ; le choix se combine avec les autres filtres.
- **Dépôt-vente** : avec plus d'un rayon, des onglets « Tout · Meubles · Vêtements » en haut de la page ; un déposant apparaît dans un onglet s'il a au moins une pièce de ce rayon, et seules ces pièces sont listées. La fenêtre de dépôt garde une catégorie par pièce (un même déposant peut déposer des deux).
- Excel : la feuille Articles gagne une colonne « Rayon » (lecture seule ; l'import l'ignore, la catégorie suffit).
- Sauvegardes : les deux réglages sont validés (chaînes, tailles, nombre) ; absents = comme avant.

### 5. Repères de référence

- Nouvelle fonction `nextReference(products, rayon, category, settings)` dans `src/lib/reference.ts` :
  - on prend, dans le rayon, l'article créé le plus récemment (`createdAt`) ;
  - si sa référence suit le schéma par catégorie (`<préfixe de sa catégorie>-<nombre>`), on garde la suggestion actuelle par catégorie (`suggestReference`), pour ne rien changer aux boutiques qui l'utilisent ;
  - sinon, si elle se termine par un nombre (« M245 », « V-031 »), on propose le même début avec le plus grand nombre de ce début dans le rayon, plus un, en gardant le nombre de chiffres (« M246 », « V-032 ») ;
  - sinon (pas d'article dans le rayon, ou référence sans nombre), la suggestion par catégorie actuelle.
- Le champ référence de la fiche affiche sous lui « Dernière référence : M245 (Buffet chêne), le 1er décembre » pour le rayon choisi.
- Pendant la saisie, si la référence existe déjà (même règle qu'à l'enregistrement : `normalizeReference`), message immédiat « Déjà utilisée par « Buffet chêne ». » ; l'enregistrement reste refusé comme aujourd'hui.
- Mêmes suggestions dans l'achat en lot et le dépôt (qui utilisent déjà `suggestReference`) : ils passent à `nextReference` en tenant compte des références déjà attribuées dans la même saisie.

### 6. Onglet Dépôt-vente permanent

- L'onglet apparaît toujours dans le menu ; le bouton « Nouveau dépôt » n'est plus désactivé ; la case « Dépôt-vente » disparaît des Réglages.
- Le champ `Settings.consignment` reste lu et écrit tel quel dans les sauvegardes (compatibilité), mais n'a plus d'effet.

## Précisions après relecture (choix de l'assistant, à valider)

1. **Argent dû aux déposants** : les onglets de rayon du Dépôt-vente filtrent seulement les pièces affichées. Le montant « à reverser », le bouton « Reverser » et le relevé imprimé couvrent toujours **toutes** les pièces du déposant, tous rayons confondus, pour qu'on ne sous-paie jamais un déposant par erreur. Quand un déposant a aussi des pièces dans un autre rayon, une ligne le rappelle (« + 3 pièces dans Meubles »).
2. **Suggestion de référence** : le format (« M », « V- »…) vient de l'article créé le plus récemment dans le rayon ; le plus grand numéro de ce format se cherche dans **tous** les articles, archivés, en dépôt et importés compris, parce qu'une référence est unique dans toute la boutique. La suggestion n'est donc jamais un doublon.
3. **Dépôt-vente pour tous** : tout ce que le réglage `consignment` cachait devient visible (onglet, type « Déposant » dans Clients et fournisseurs, bouton « Nouveau dépôt »).
4. **Sauvegardes** : `vatAsked` est conservé à la restauration d'une sauvegarde qui ne l'a pas (comme `closeDays` aujourd'hui), pour ne pas reposer la question. `articlesView` est une préférence d'affichage : il n'est ni exporté ni restauré, la machine garde le sien.
5. **Carte « TVA »** : une boutique a déjà répondu si elle a activé la franchise ou le régime de la marge ; la carte n'apparaît qu'aux boutiques restées sur le réglage par défaut (TVA normale jamais confirmée).
6. **Excel** : la colonne « Rayon » n'apparaît que s'il y a plus d'un rayon ; l'export d'une boutique à un seul rayon ne change pas.
7. **Renommer une catégorie** (qui réécrit déjà ses articles) déplace aussi son rangement de rayon.

## Laissé au constructeur

- Noms exacts des petites fonctions, découpage des composants (nouveau composant pour le tableau, pour la carte « TVA »).
- Mise en page exacte du tableau et des onglets, dans le style existant (`segmented`, `filter-bar`).
- Texte exact des aides, dans le ton des écrans actuels.

## Tests attendus

- `rayons.test.ts` : sans réglage tout est « Meubles » ; catégorie rangée / inconnue ; ajout du rayon Vêtements.
- `reference.test.ts` : schéma par catégorie conservé ; « M245 » → « M246 » ; zéros gardés (« V-009 » → « V-010 ») ; rayons séparés ; doublon détecté.
- `legalId.test.ts` (ou équivalent) : 14, 9 et autre nombre de chiffres, espaces.
- `settings`/`backup.test.ts` : nouveaux réglages restaurés, valeurs invalides refusées, ancienne sauvegarde sans eux OK, article gardant sa catégorie.
- Composants : la carte TVA disparaît après réponse ; l'onglet Dépôt-vente est présent sans réglage.
