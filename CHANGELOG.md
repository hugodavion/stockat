# Historique des versions

## 1.6.2

- Bandeau discret d'aide sur téléphone et tablette pour ajouter l'icône Stockat sur l'écran d'accueil (bouton direct sur navigateur compatible, instructions iPhone/iPad et Android, masqué automatiquement une fois lancé depuis l'icône ou fermé) + astuce sous le QR code côté ordinateur.
- Documentation sécurité (`SECURITY.md`), prise en main (`README.md`) et checklist de publication (`RELEASE.md`) mises à jour pour l'accès Wi-Fi local et le connecteur Web Sync v1.

## 1.6.1

- Mise en page des onglets **Réglages → Boutique en ligne**, **Réglages → Téléphone et tablette** et de la fenêtre de conflits alignée sur le style Stockat (marges internes, champs bordurés, espacement des boutons et tableau des appareils autorisés lisible sans chevauchement).
- Contraste amélioré des boutons secondaires dans la barre latérale sombre et dans les bandeaux d'action (synchronisation, sélection groupée, hors-ligne).
- Ajustements mobile : suppression du débordement horizontal dans Réglages sur petit écran, taille normale conservée pour les cases à cocher, défilement du menu tiroir ouvert et en-tête fixe compact sur les pages courtes.

## 1.6.0

Accès téléphone et tablette (Wi-Fi local)
- Nouvel onglet **Réglages → Téléphone et tablette** (désactivé par défaut, avec option de démarrage automatique à l'ouverture de Stockat) permettant d'utiliser **toutes les fonctions métier de Stockat** depuis un téléphone ou une tablette sur le Wi-Fi de la boutique (ou un VPN privé type Tailscale) tant que l'ordinateur est ouvert.
- Base unique sur l'ordinateur (aucune donnée envoyée sur Internet) avec mise à jour en direct entre le PC, les téléphones et les tablettes.
- Appairage sécurisé par appareil (QR code avec choix du réseau ou code PIN à 6 chiffres valable 5 minutes à usage unique), sessions glissantes de 30 jours révocables en un clic depuis le PC, blocage des IP publiques et protection CSRF / DNS rebinding.
- Interface mobile et tablette adaptée au tactile (menu tiroir, boutons rapides Vendre / Achat toujours visibles, défilement fluide des tableaux et fenêtres plein écran sur petit mobile).
- La restauration d'une sauvegarde et l'effacement complet restent réservés à l'ordinateur (l'export reste disponible sur téléphone et tablette).

Boutique en ligne (connecteur générique optionnel)
- Nouvel onglet **Réglages → Boutique en ligne** (désactivé par défaut) compatible avec le protocole ouvert **Stockat Web Sync v1** (`docs/web-sync-api.md`) : publication des articles sélectionnés (prix TTC sans données internes + envoi incrémental des photos) et import idempotent des ventes et réservations web.
- Clé d'accès chiffrée par Windows (`safeStorage`), jamais incluse dans les sauvegardes JSON.
- Publication et dépublication en masse depuis la page Articles (sélection multiple en cartes et en tableau), badge « En ligne », filtre « Publiés en ligne », bouton « Synchroniser » dans la barre latérale, et bouton « Publier tout le stock disponible ».
- Protection des stocks, des clôtures journalières SHA-256 et mise en pause automatique après restauration ou réinitialisation ; file de conflits avec actions « Réessayer » et « Classer ».

Fiabilité
- Protection mono-instance renforcée : si une nouvelle instance est lancée lors d'une mise à jour ou d'une reprise, l'ancienne ferme proprement le serveur local et sauvegarde ses données avant de rendre la main.
- Compatibilité HTTP LAN complète (génération d'identifiants et empreintes SHA-256 disponibles même hors HTTPS sur iOS et Android).
- Inventaire guidé enregistré en une seule transaction atomique.

## 1.5.9

- Nouvel installateur Windows 100 % autonome (sans moteur NSIS) : supprime définitivement les erreurs opaques « code 2 », affiche une vraie barre de progression de 0 à 100 % et détecte automatiquement si une ancienne version était placée sur le Bureau ou dans OneDrive pour la migrer proprement vers le dossier d'applications local (sans jamais toucher aux articles, clients, ventes, photos ni sauvegardes).
- Icône de raccourci Bureau et Menu Démarrer versionnée pour afficher immédiatement le nouveau logo chat-carton dès la mise à jour, sans attendre le vidage du cache Windows.
- En cas d'imprévu (antivirus, espace disque, fichier verrouillé), l'écran d'erreur indique désormais la cause précise, propose d'installer dans le dossier standard en un clic et permet de copier le rapport complet.

## 1.5.8

- Correctif de l'installateur Windows (erreur « code 2 » lors de la mise à jour depuis une ancienne version 1.2–1.5.4) : un ancien désinstalleur défaillant ou une ancienne clé utilisateur pointant vers `Program Files` ne bloque plus l'installation, et Stockat est fermé proprement avant la copie des fichiers. Les données restent intactes.

## 1.5.7

- Fenêtre d'installation 100 % personnalisée aux couleurs Stockat (plus de fenêtre Windows grise par défaut) : détection automatique de l'installation existante ou d'un doublon, élévation administrateur automatique si nécessaire, fermeture propre de Stockat, barre de progression et vérification réelle de la version installée sur le disque.
- Nouveau logo Stockat (chat siamois dans son carton, détouré au pixel près) appliqué partout : icône Windows, onglet navigateur, menu latéral, premier lancement, page photo téléphone et installateur.

## 1.5.6

- Nouveau logo Stockat appliqué partout (icône de l'application Windows, barre des tâches, onglet navigateur, menu latéral, premier lancement et installateur).
- Nouvel installateur personnalisé Stockat :
  - Détecte automatiquement les anciennes installations (y compris sous l'ancien identifiant 1.2–1.5.2, dans `Program Files` comme dans le profil utilisateur) et supprime l'écran de choix « Pour tous / Uniquement pour moi » qui créait des doublons.
  - Demande automatiquement l'autorisation administrateur Windows quand Stockat est installé dans `Program Files`, et nettoie automatiquement un éventuel doublon installé par erreur.
  - Ferme proprement Stockat s'il est encore ouvert (en déclenchant d'abord sa sauvegarde de fermeture), actualise les raccourcis Bureau et Menu Démarrer, libère l'ancien dossier `llm` (jusqu'à 450 Mo sur les installations 1.2/1.3) et vérifie que le nouveau `Stockat.exe` est bien en place. Les données de la boutique ne bougent jamais.

## 1.5.5

- Mise à jour depuis une version 1.5.2 ou antérieure installée pour tous les utilisateurs (`Program Files`) : l'installateur demande correctement les droits administrateur lors de la mise à jour automatique, remplace bien le programme existant (sans boucle) et nettoie les anciennes entrées du registre Windows. Les données de la boutique ne bougent pas.

## 1.5.4

Sauvegardes et fiabilité
- Une sauvegarde effectuée après un inventaire guidé ou après la suppression d'un client ayant d'anciennes réservations se restaure désormais normalement.
- Les ventes enregistrées TTC gardent leurs montants d'origine à la restauration même si la boutique passe ensuite en saisie HT.
- Si un dossier de copie externe (clé USB) est débranché, la copie locale des photos, du registre des achats et du livre des recettes continue de s'enregistrer normalement.
- Fermer la fenêtre par un double clic sur la croix n'interrompt plus la sauvegarde de fermeture.
- La restauration manuelle accepte les sauvegardes jusqu'à 100 Mo (comme l'application bureau) et vérifie le fichier avant de toucher aux données.
- Réimporter un classeur Excel exporté par Stockat ou un fichier CSV partiel conserve la description et les champs non présents dans le fichier.
- Fiche article : impossible d'effacer par erreur les photos existantes en enregistrant avant la fin de leur chargement ; la date d'achat est contrôlée à l'enregistrement.

Interface, ventes et TVA
- Tableau de bord : les blocs « CA sur 12 mois » et « Alertes stock » s'affichent toujours, même sans client à prévenir ni article dormant.
- L'option « Masquer les prix d'achat et les marges » masque aussi la carte de marge du mois et les montants d'achat dans les derniers mouvements du tableau de bord.
- La fenêtre Réserver se réinitialise correctement et peut être utilisée plusieurs fois de suite sans redémarrer Stockat.
- Les mouvements de dépôt-vente et de restitution affichent leur vrai libellé (« Dépôt-vente », « Rendu au déposant »).
- Page Chiffre d'affaires : dans le détail des ventes, le « CA TTC » d'une pièce en dépôt-vente correspond désormais à la commission (comme le total en bas du tableau).
- Bon de vente : la TVA normale sur la livraison reste affichée sur un bon au régime de la marge, la livraison passe à 0 % de TVA en franchise, la référence chèque/virement apparaît sur le bon et un bon annulé reste lisible avec la mention « Annulé ».
- Fenêtre Vendre : retirer des articles sous deux lignes désactive bien le prix global, changer de client retire une réservation qui ne lui appartient plus, et changer de moyen de paiement efface la référence cachée.
- Inventaire guidé : les lignes laissées vides ne remettent plus le stock à zéro ; l'écart est calculé sur le stock réel au moment de la validation et met à jour l'état de l'article.
- Photo depuis le téléphone : un nouveau QR code remplace automatiquement l'ancien code mémorisé, la fermeture de la liaison est immédiate et les essais de code erronés sont limités.
- Copie sur clé USB : les noms de clés avec accents s'affichent correctement, l'espace libre prend en compte le registre et le livre des recettes, et les nouvelles photos sont synchronisées avant la copie.

## 1.5.3

- Mise à jour depuis la 1.5.2 ou avant : Stockat reste dans le même dossier, et l'ancienne entrée « Stockat » disparaît de Paramètres Windows › Applications (elle aurait désinstallé la nouvelle version). Les données ne bougent pas.

## 1.5.2

- Mise à jour automatique plus fiable : le téléchargement est retenté s'il est coupé, et une recherche lancée à la main n'interrompt plus un téléchargement en cours.
- Réglages › Mises à jour indique la vraie raison quand une mise à jour n'aboutit pas.

## 1.5.1

- Tableau de bord : la question sur la TVA et l'en-tête « Derniers mouvements » sont mieux mis en page.

## 1.5.0

Livre des recettes
- Nouveau : le livre des recettes, dans la page Chiffre d'affaires (onglet « Livre des recettes »). Stockat y inscrit tout seul chaque somme encaissée, dans l'ordre : ventes, acomptes de réservation et annulations (en négatif, le jour où elles sont faites). Totaux par jour, par mois et par mode de paiement, impression et export Excel.
- Une copie est enregistrée automatiquement dans Documents › Stockat › sauvegardes › recettes, avec une empreinte sur chaque ligne qui révèle toute modification. Une copie est aussi gardée avant tout effacement ou restauration.
- Nouveau réglage facultatif « Figer les journées de plus de 7 jours » (Réglages › Boutique et bon de vente, désactivé par défaut) : les totaux des journées passées ne peuvent plus changer, et une vente saisie à une date de plus de 7 jours est comptée aujourd'hui. Rien ne change pour vous tant que vous ne l'activez pas.

Achats et ventes en lot
- Nouveau : « Achat en lot » (registre des achats, ou lien dans la fenêtre Achat). Un seul prix pour plusieurs objets (débarras, succession) : vous saisissez une fois le vendeur et sa pièce d'identité, puis la liste des objets. Chaque objet reçoit sa fiche et sa propre ligne au registre, avec la mention du lot. Le prix est réparti selon les prix de vente prévus, et chaque part peut être ajustée.
- Nouveau : dans la fenêtre Vendre, « Prix global pour ces articles » vend plusieurs articles pour un seul prix, réparti entre eux. La marge de chaque article reste juste.

Dépôt-vente
- Nouveau : l'onglet « Dépôt-vente », toujours présent dans le menu. Vous y enregistrez les pièces (meubles, vêtements…) confiées par un particulier, avec sa pièce d'identité, le prix de vente et votre commission (en pourcentage, ou un net promis au déposant, garanti ou non). Chaque pièce reçoit sa fiche, un badge « Dépôt » et sa ligne au registre des achats.
- Une pièce en dépôt se vend avec la fenêtre Vendre habituelle. Seule votre commission compte dans le chiffre d'affaires, la marge et le livre des recettes. Le bon de vente indique que l'article est vendu pour le compte de son déposant.
- L'onglet montre, pour chaque déposant, ce qui est en boutique, vendu, à reverser ou déjà reversé, et signale les contrats échus. Boutons « Reverser », « Rendre » (pièce reprise par le déposant), « Bon de dépôt » à faire signer et « Relevé » pour le déposant.

- Avec les rayons Meubles et Vêtements, l'onglet se trie en « Tout · Meubles · Vêtements ». Ce qui est à reverser à un déposant reste le total de toutes ses pièces, et une ligne indique les pièces qu'il a dans l'autre rayon.

Rayons (Meubles, Vêtements…)
- Nouveau : Réglages › Articles et étiquettes › Catégories › « Rayons ». Un bouton ajoute le rayon « Vêtements » avec ses catégories (Haut, Pantalon, Jupe, Robe, Veste / Manteau, Chaussures, Sac, Accessoire). Vous pouvez aussi créer, renommer ou retirer vos propres rayons, et ranger chaque catégorie dans un rayon.
- Vos catégories existantes vont toutes dans le rayon « Meubles » : rien n'est perdu ni modifié. Tant qu'il n'y a qu'un rayon, rien ne change à l'écran.
- Avec plusieurs rayons : onglets « Tous les rayons · Meubles · Vêtements » dans Articles, choix du rayon sur la fiche article, et colonne « Rayon » dans l'export Excel.

Références
- La fiche d'un nouvel article propose la référence suivante en suivant votre habitude (par exemple M246 après M245), rayon par rayon.
- Sous le champ, « Dernière référence : … » rappelle la dernière référence saisie dans le rayon, avec l'article et la date.
- Une référence déjà utilisée est signalée dès la saisie, avec le nom de l'article qui la porte.

Articles en tableau
- Nouveau : en haut de la page Articles, « Cartes / Tableau ». Le tableau montre un article par ligne (référence, nom, catégorie, état, quantité, prix) pour lire le stock plus vite, avec les mêmes filtres et les mêmes actions. Le choix est retenu sur cet ordinateur.

TVA et SIREN
- Au premier lancement, Stockat demande une seule fois si la boutique facture la TVA (non, franchise ; oui, TVA normale ; oui, régime de la marge). Les boutiques déjà installées voient la question une fois sur le tableau de bord. La réponse se change ensuite dans Réglages › Boutique et bon de vente (choisir son régime de TVA à cet endroit compte aussi comme réponse).
- En franchise, les bons de vente portent la mention « TVA non applicable, article 293 B du Code général des impôts ».
- Le champ « SIRET ou SIREN » accepte les deux. Les bons de vente, bons de dépôt, le livre des recettes et le registre des achats affichent le SIREN, déduit du SIRET.

Copie de sécurité sur clé USB
- Nouveau : une fois par semaine, Stockat propose de copier vos données sur une clé USB ou un disque dur externe, pour les protéger d'une panne, d'un vol ou d'un incendie de l'ordinateur. Il suffit de cliquer « Faire la copie maintenant » puis de brancher la clé : Stockat la trouve, copie tout (données, photos, registre des achats, livre des recettes) dans le dossier « Stockat-sauvegarde » de la clé, et dit quand on peut la retirer. « Me le rappeler demain » repousse au lendemain.
- La copie peut aussi se faire à tout moment : Réglages › Sauvegardes › « Copier sur une clé USB maintenant », avec la date de la dernière copie.
- Pour retrouver ses données sur un autre ordinateur : Restaurer, puis le fichier stockat-dernier.json de la clé ; les photos sont relues sur la clé si elle est branchée.

TVA par article
- Nouveau : sur la fiche article, « TVA à la vente » : « Comme la boutique » (par défaut, rien ne change), « Régime de la marge », ou une TVA normale à 20 %, 10 %, 5,5 %, 2,1 % ou 0 %. Utile au régime de la marge pour un meuble acheté neuf à un professionnel, qui se vend avec la TVA normale.
- Chaque vente garde la TVA de l'article au moment de la vente : modifier la fiche plus tard ne change pas les ventes passées.
- Bon de vente mixte : les articles au régime de la marge restent sans TVA, les articles à TVA normale portent la mention de leur taux, et le total indique « dont TVA » pour chaque taux.
- Le prix d'achat se saisit toujours TTC. Pour un article à TVA normale dans une boutique au régime de la marge, Stockat retire la TVA récupérable pour calculer la marge.
- Le chiffre « TVA » de la page Chiffre d'affaires et du tableau de bord devient la TVA réellement encaissée (articles à TVA normale et livraison). Au régime de la marge, il était auparavant calculé à tort sur tout le prix de vente ; la « TVA due sur la marge » ne change pas.
- Au régime de la marge, le chiffre d'affaires HT est maintenant le prix de vente moins la TVA due sur la marge (il retirait à tort 20 % de tout le prix). La page Chiffre d'affaires affiche la TVA collectée et la TVA due sur la marge : leur somme avec le HT redonne le TTC.
- La marge d'une vente passée ne change plus si la boutique entre dans le régime de la marge ou en sort.
- L'export Excel des articles a une nouvelle dernière colonne « TVA », que l'import sait relire.

Paiement avec plusieurs moyens
- Nouveau : dans la fenêtre Vendre, « Payer avec plusieurs moyens » répartit l'encaissement entre 2 à 10 moyens (par exemple une partie en espèces, le reste par carte). La dernière ligne prend automatiquement le reste. Rien ne change si vous gardez un seul moyen.
- Le bon de vente détaille chaque moyen et son montant. Le livre des recettes inscrit une ligne par moyen, donc les totaux par mode de paiement sont justes. L'export Excel et les sauvegardes gardent le détail.
- Dans l'export Excel, le mode de paiement des ventes et des acomptes s'écrit désormais en toutes lettres (« Carte bancaire » au lieu de « carte »).

Corrections
- Les textes parlent d'« articles » plutôt que de « meubles », puisque la boutique peut aussi vendre des vêtements.
- Tableau de bord et page Chiffre d'affaires : la marge après TVA sur la marge s'appelle « nette » (« TVA sur marge 60 € » se lisait comme un montant de TVA).
- Un SIREN écrit avec des points ou des tirets (123.456.789) est reconnu.
- Une référence en code-barres (plus de 12 chiffres) n'est plus prise pour une numérotation à suivre.
- Une sauvegarde contenant un achat enregistré depuis la fiche article (case « Enregistrer l'achat ») pouvait être refusée à la restauration. Elle se restaure maintenant normalement.
- Export Excel, feuille Ventes : pour une boutique qui saisit ses prix HT, le montant des articles, les frais de livraison et le reste à encaisser sont maintenant en TTC, comme sur le bon (ils étaient en HT).
- Page Chiffre d'affaires : la ligne « Livraison » du détail des ventes montre la même marge que celle comptée dans le total.
- L'import Excel reconnaît aussi les libellés de la fiche article dans la colonne « TVA » (« TVA normale 10 % », « Comme la boutique », « Régime de la marge »).

## 1.4.0

Couleurs
- Nouvelles couleurs, plus harmonieuses : « Bordeaux et lin » (par défaut), « Bleu ardoise et sable », « Prune », « Nuit » et « Contraste élevé ». Le thème « Sauge et crème » est retiré : s'il était choisi, Stockat repasse sur « Bordeaux et lin ».
- Nouveau thème « Noël » : rouge, vert sapin et doré.
- Nouveau : « Ma palette », pour choisir vous-même trois couleurs (boutons principaux, boutons secondaires et menu, fond). Stockat garde le texte lisible quoi qu'on choisisse.
- Changer de thème ne fait plus clignoter les boutons.

Bon de vente et registre
- Nouveau réglage « TVA sur la marge (biens d'occasion) » : le bon de vente n'affiche alors plus de TVA et porte la mention « Régime particulier – Biens d'occasion », comme la loi l'exige.
- Le bon de vente s'affiche comme une vraie page avant l'impression.
- Registre des achats : chaque achat garde son numéro pour toujours, même si un achat plus ancien est saisi après coup. Une copie du registre est enregistrée automatiquement chaque mois (Documents › Stockat › sauvegardes › registre), avec une empreinte sur chaque ligne qui révèle toute modification. Une copie est aussi gardée avant tout effacement ou restauration.

Sauvegardes et mises à jour
- Sauvegardes automatiques plus sûres : en plus des copies récentes, Stockat garde la dernière copie de chacun des 14 derniers jours travaillés. Une erreur remarquée plusieurs jours après peut ainsi être rattrapée.
- La sauvegarde faite à la fermeture ne contient plus les photos (elles sont déjà copiées à côté). Elle ne peut plus échouer dans une boutique qui a beaucoup de photos. Une clé USB choisie après coup reçoit bien toutes les photos.
- Les anciens fichiers d'installation téléchargés par les mises à jour sont supprimés automatiquement (jusqu'à 567 Mo libérés). Les données de la boutique ne sont pas concernées.
- Seul l'installateur (Setup) est désormais publié. La version portable, qui ne se mettait pas à jour toute seule, n'est plus proposée : une ancienne version portable continue de marcher, et le Setup reprend les mêmes données.
- L'assistant « Par écrit » est retiré : les boutons Vendre et Achat restent le moyen le plus simple et le plus sûr. Les mises à jour sont aussi bien plus légères à télécharger (98 Mo au lieu de 567 Mo).

Petites retouches
- Croix de fermeture et bouton « Plus » bien centrés, flèche des listes déroulantes qui ne déborde plus, cases à cocher aux couleurs du thème.

## 1.3.0

Plus simple à lire et à utiliser
- Taille du texte réglable : Normal, Grand ou Très grand (Réglages › Apparence).
- Textes corrigés (accents, mots plus clairs : « Disponible », « Stock bas », « Quantité déjà en stock »…), y compris sur le bon de vente.
- Tableau de bord : un bloc « Aujourd'hui » en tête, avec les ventes du jour et ce qu'il reste à faire (réservations qui se terminent, livraisons, clients à prévenir).
- Fiche article plus courte : l'essentiel en haut (nom, catégorie, référence, prix), le reste replié. La référence est proposée automatiquement.
- Vente plus simple : on tape le nom du client (une nouvelle fiche est créée si besoin), les champs de livraison n'apparaissent que pour une livraison, le total à encaisser est affiché en grand.
- Cartes d'articles allégées : « Vendre » et « Fiche », les autres actions dans « Plus ». Filtres regroupés.
- Réglages en onglets, enregistrés automatiquement : plus besoin de cliquer sur « Enregistrer ».

Pour la boutique
- Logo de la boutique sur le bon de vente, et en option sur les étiquettes.
- Mention « TVA non applicable, article 293 B du CGI » pour les micro-entreprises, et texte libre en bas du bon de vente.
- Option pour masquer les prix d'achat et les marges si les clients voient l'écran.
- Format et contenu des étiquettes réglables par défaut dans les réglages.

## 1.2.2

- Mise à jour plus visible : un bandeau en haut de l'écran indique le téléchargement de la nouvelle version avec son pourcentage, puis qu'elle est prête, avec un bouton « Installer maintenant ».
- Le bandeau reste visible quand on fait défiler la page. Le même suivi apparaît dans Réglages › Mises à jour.

## 1.2.1

- Mise à jour de sécurité des composants du logiciel. Rien ne change dans l'utilisation.
- Première version distribuée par la mise à jour automatique : les logiciels en 1.2.0 la proposent d'eux-mêmes.

## 1.2.0

Étiquettes et impression
- Correction : une étiquette ou un bon de vente ne sort plus en plusieurs pages (ou plusieurs étiquettes) presque vides.
- Aperçu PDF avant d'imprimer, pour le bon de vente, les étiquettes et le registre des achats.
- Nouvelles étiquettes prix : feuilles A4 (4 à 24 étiquettes par feuille) ou rouleau, plusieurs articles d'un coup, cadre décoratif, prix sans « ,00 ». Le choix du contenu est retenu.
- Code-barres facultatif sur les étiquettes (décoché par défaut, utile seulement avec une douchette).
- Bon de vente plus lisible (colonnes espacées).

Nouveautés
- Valeur du stock au prix de vente et marge potentielle (tableau de bord et page Articles).
- Trois lectures de la marge : TTC, HT (TVA classique) et nette (TVA sur marge). Celle mise en avant se choisit dans Réglages ; sans choix, les chiffres restent ceux d'avant.
- Catégories personnalisables : ajout depuis la fiche article, renommage, ordre et retrait dans Réglages.
- Champs libres sur les fiches articles, en plus des dimensions, matière, époque et style.
- Jusqu'à 8 photos par article.
- Âge du stock : « En stock depuis… », filtre et liste des pièces en stock depuis longtemps.
- Fiche client : ce que recherche le client, et alerte « Clients à prévenir » quand une pièce correspondante est en stock.
- Registre des achats (le « livre de police » obligatoire) tenu automatiquement, avec mode de paiement et pièce d'identité du vendeur particulier. Imprimable et exportable.
- Journal filtrable par période et affiché par pages de 100 lignes.
- Ajout d'un article à une vente en tapant sa référence ; une douchette, si vous en avez une, fonctionne aussi.
- Mise à jour automatique : les prochaines versions se téléchargent seules et s'installent à la fermeture, après la sauvegarde.

Fiabilité
- Sauvegardes automatiques regroupées (elles repartaient à chaque modification) ; les photos ne sont copiées qu'une fois dans le dossier de sauvegarde.
- Calculs du stock et des statistiques plus rapides sur un gros catalogue.
- Base mise à niveau automatiquement (v5, photos à part) ; les sauvegardes v1 à v4 restent acceptées.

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
