# Améliorations futures

Liste des chantiers repérés mais pas encore faits, du plus important au moins important.

## Obligations légales

### Logiciel de caisse certifié (loi anti-fraude à la TVA)
- **Le problème** : une boutique assujettie à la TVA qui enregistre des ventes à des particuliers doit utiliser un logiciel de caisse certifié (type NF525 ou certification équivalente, article 286 du CGI). Stockat ne l'est pas.
- **Qui est concerné** : les boutiques qui facturent la TVA (régime normal ou TVA sur la marge). Les micro-entreprises en franchise de TVA (« TVA non applicable, art. 293 B ») ne le sont pas.
- **À faire** :
  1. Recenser le régime de TVA de chaque cliente et faire confirmer les règles par un comptable.
  2. Si besoin, mettre les ventes aux normes : ventes inaltérables (pas d'effacement, seulement des annulations tracées), clôtures journalières, mensuelles et annuelles avec totaux cumulés, archivage signé, journal des événements.
  3. Puis passer une certification par un organisme accrédité (coût et délai à chiffrer), ou orienter ces clientes vers une caisse certifiée et garder Stockat pour le stock.

## Fonctions pour les boutiques d'occasion

### Dépôt-vente
- **Le besoin** : vendre des meubles confiés par des particuliers, puis leur reverser le prix moins une commission.
- **À faire** :
  - un article peut être marqué « en dépôt », avec le déposant, le prix convenu, la commission (en % ou en montant) et la date de fin du dépôt ;
  - à la vente, Stockat calcule ce qui est dû au déposant et ce que gagne la boutique (la marge, c'est la commission) ;
  - une liste « À reverser » par déposant, avec un bon de reversement imprimable ;
  - fin de dépôt : rendre l'objet ou baisser le prix ;
  - un contrat de dépôt imprimable.
- **Attention** : un objet en dépôt n'est pas un achat, il ne va pas au registre des achats. Ses règles de TVA sont différentes : à vérifier avec un comptable.

### Achat en lot (débarras, succession)
- **Le besoin** : payer un prix global pour plusieurs objets, puis vendre chaque objet séparément.
- **À faire** : saisir le lot (prix total, vendeur, pièce d'identité), créer ses articles, puis répartir le prix entre eux, au choix à parts égales, selon les prix de vente prévus ou à la main. Le registre des achats montre le lot avec la liste de ses objets.

### Paiement en plusieurs moyens
- **Le besoin** : régler une vente en partie en espèces et en partie par carte, ou en plusieurs fois.
- **À faire** : une vente peut avoir plusieurs règlements (moyen, montant, date). Le bon de vente les détaille, la page Chiffre d'affaires fait les totaux par moyen de paiement (utile pour le comptage de la caisse) et affiche le reste à payer.
- **Attention** : les ventes déjà enregistrées n'ont qu'un seul moyen de paiement. Il faudra une nouvelle version de la base qui les transforme en un seul règlement, sans rien perdre.

### Suivi des clients
- **Le besoin** : prévenir un client quand son meuble est prêt, ou quand un meuble qu'il cherche arrive.
- **À faire** :
  - une liste de souhaits par client (par exemple « armoire en chêne, 150 cm de large maximum ») ;
  - Stockat signale les clients intéressés quand un article correspondant entre en stock ;
  - un message prêt à copier ou à envoyer par SMS ou courriel depuis le téléphone ou la messagerie de la boutique. Stockat n'envoie rien lui-même : tout reste local.

## Distribution et mises à jour

### Avertissement Windows SmartScreen
- **Le problème** : sans certificat de signature reconnu, Windows peut afficher « Windows a protégé votre ordinateur » à l'installation.
- **À faire** : acheter un certificat de signature de code (OV ou EV, ou le service Azure Trusted Signing) et le brancher dans la CI (`CSC_LINK` / `CSC_KEY_PASSWORD`). C'est payant, mais rien n'est à changer dans le code.

### Vérifier la signature de l'installateur téléchargé
- **Le problème** : la mise à jour automatique vérifie l'empreinte annoncée dans `latest.yml`, mais ce fichier vient du même dépôt GitHub que l'installateur. Si le compte GitHub était piraté, une fausse mise à jour serait acceptée.
- **À faire** : une fois un vrai certificat en place, vérifier avant l'installation que l'installateur est signé par le même éditeur que le Stockat installé (signature Authenticode). En attendant, protéger le compte GitHub par la double authentification.

### Dépôt des versions public
- Le dépôt `stockat-releases` est public : n'importe qui peut télécharger l'installateur. Ce n'est pas un risque pour les données des clientes. À rendre privé seulement si la mise à jour passe un jour par un serveur avec authentification.

## Autres pistes

- **Rappel de copie externe** : proposer régulièrement de choisir une clé USB ou un dossier synchronisé, tant qu'aucune copie externe n'est réglée (aujourd'hui les sauvegardes restent sur le même disque).
- **Remontée des problèmes** : un bouton « Envoyer un rapport » qui prépare un courriel avec la version et la dernière erreur, pour savoir quand une cliente a un souci.
- **Changement d'ordinateur** : un assistant « Transférer Stockat vers un nouveau PC » (sauvegarde complète avec photos, puis restauration guidée).
- **TVA par article** : sous le régime de la marge, permettre qu'un article acheté neuf à un professionnel soit vendu avec la TVA normale.
- **Code** : découper `SettingsView.tsx` et `ProductForm.tsx`, sortir le calcul des totaux du bon de vente dans `src/lib/`, tester l'import et l'export Excel.

## Écarté

- **Vente en ligne (Leboncoin, Facebook, site marchand)** : Stockat est un logiciel indépendant, prévu pour beaucoup de boutiques différentes et pour fonctionner sans service extérieur. On ne le relie donc pas à une plateforme de vente.
