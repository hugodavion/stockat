# Stockat

Logiciel Windows local pour une petite activité d'achat-revente. Il tient le catalogue, le stock, les achats, les ventes, les clients, les fournisseurs et la marge. Rien n'est envoyé en ligne.

Les données restent sur l'ordinateur. Une copie JSON est écrite automatiquement dans `Documents\Stockat\sauvegardes`. Une mise à jour du logiciel n'efface pas le registre.

## Ce que fait le logiciel

- Catalogue d'articles avec référence, photo, catégorie, description et prix
- Photo envoyée depuis le téléphone, sur le même Wi-Fi, pendant que Stockat est ouvert
- Stock d'ouverture, entrées, ventes, corrections et alertes
- Blocage des sorties quand le stock est insuffisant
- Journal des mouvements, annulation traçable, bons de vente numérotés
- Carnet de clients et fournisseurs
- Chiffre d'affaires HT/TTC, TVA et marge historique
- Saisie en langage naturel, relue avant enregistrement
- Import CSV ou Excel, export Excel, sauvegarde et restauration JSON
- Nom de l'entreprise, coordonnées et thèmes de couleurs

Ce n'est pas un logiciel de facturation certifié, ni une caisse, ni une comptabilité, ni un outil cloud multiutilisateur.

## Développement

Prérequis : Node.js 20 ou supérieur, npm 10 ou supérieur.

```powershell
npm ci
npm run check
```

Commandes utiles :

- `npm run dev` : interface dans le navigateur
- `npm run dev:desktop` : fenêtre Electron en développement
- `npm run dist` : installateur et version portable Windows x64

Aucune variable d'environnement n'est requise. Voir `.env.example`.

## Livraison Windows

```powershell
npm ci
npm run check
npm run dist
```

Les fichiers sortent dans `dist-exe` :

- `Stockat-<version>-Setup-x64.exe` : installation Windows x64
- `Stockat-<version>-Portable-x64.exe` : exécutable sans installation

Le numéro vient de `package.json`. On l’augmente à chaque livraison : un correctif change le dernier chiffre, une fonction nouvelle change le chiffre du milieu.

Sur GitHub, le job « Installateur Windows » publie ces fichiers dans [Releases](https://github.com/dariohd/stockat/releases), sous le tag de cette version. Si Stockat est déjà installé, le Setup le dit dès le premier écran et propose la mise à jour.

Une mise à jour n'écrase pas le registre. La version portable conserve elle aussi les données dans le profil Windows. Copier l'exécutable sur une clé USB ne déplace pas les données : utilisez la copie externe des réglages.

La procédure complète est dans `RELEASE.md`.

## Compatibilité des données

Certains identifiants internes restent volontairement ceux de l'ancienne appellation, pour ne pas ouvrir un registre vide après une mise à jour :

- base IndexedDB `comptoir-atelier`
- identifiant d'application `fr.dariohd.comptoir`
- profil Windows `%AppData%\Le Comptoir`
- anciens bons de vente `LC-AAAA-000001`

Les nouveaux bons utilisent le préfixe neutre `INV-`. Les numéros `LC-` déjà attribués sont conservés. Les anciennes sauvegardes restent lisibles, les nouvelles copies vont dans `Documents\Stockat\sauvegardes`.

## Licence

MIT. Voir `LICENSE`.
