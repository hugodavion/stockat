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
