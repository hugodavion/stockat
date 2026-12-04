# Procédure de livraison

## Préparer

1. Installer Node.js 20 ou supérieur et npm 10 ou supérieur.
2. Partir d'un arbre Git propre.
3. Augmenter `version` dans `package.json` si cette livraison change le logiciel. Un correctif augmente le dernier chiffre (`1.1.1`). Une fonction nouvelle augmente le chiffre du milieu (`1.2.0`).
4. Exécuter `npm ci`.
5. Exécuter `npm run check`.
6. Exécuter `npm run dist`.

`npm run check` génère les types Next.js (`next typegen`) avant le contrôle TypeScript, pour qu'un clone neuf passe les mêmes contrôles.

## Vérifier

- Installer le nouvel exécutable par-dessus la version précédente.
- Vérifier que le registre existant est conservé (profil `%AppData%\Le Comptoir`, base IndexedDB `comptoir-atelier`).
- Vérifier que le premier lancement demande uniquement le nom de la boutique, sans catalogue d'exemple.
- Tester hors connexion : lancement, article avec référence saisie, entrée, vente, bon et annulation.
- Vérifier qu'un nouveau bon porte un numéro `INV-`, et qu'un ancien numéro `LC-` n'est pas modifié.
- Restaurer une sauvegarde v2, v3, v4 (1.1.x) puis v5 (export manuel avec photos).
- Installer la 1.2.0 par-dessus une 1.1.3 contenant des photos : elles doivent rester visibles (passage de la base en v5).
- Imprimer une seule étiquette sur une imprimante d'étiquettes : une seule étiquette doit sortir.
- Vérifier la sauvegarde dans `Documents\Stockat\sauvegardes`.
- Tester un dossier externe, puis son retrait pendant une sauvegarde.
- Copie sur clé USB : bouton Réglages › Sauvegardes, brancher une clé après l'ouverture de la fenêtre (copie automatique), puis avec la clé déjà branchée (bouton). Retirer la clé pendant la copie : message clair. Restaurer `stockat-dernier.json` de la clé sur un autre compte Windows : données et photos présentes.
- Tester le compte Windows standard et un chemin contenant des accents.
- Vérifier installation, mise à jour par-dessus la version précédente et désinstallation sur Windows x64.

## Mise à jour automatique (depuis la 1.2.0)

Stockat lit `latest.yml` à l'adresse `updateFeed` de `package.json` :
`https://github.com/hugodavion/stockat-releases/releases/latest/download`.

- Le dépôt `stockat` est privé : les clients ne peuvent pas y télécharger. Les mises à jour passent donc par un dépôt **public** `hugodavion/stockat-releases` qui ne contient que les installateurs (le code reste privé).
- La CI y publie le Setup et `latest.yml` si le secret `RELEASES_TOKEN` est défini dans le dépôt `stockat` (jeton GitHub avec droit d'écriture sur `stockat-releases`). Sans ce secret, rien n'est publié et Stockat ne propose simplement pas de mise à jour.
- Les clients en 1.1.x doivent installer la 1.2.0 une fois à la main (elle apporte le module de mise à jour).
- La publication pour la mise à jour automatique ne se fait que depuis `main`. Une pull request publie seulement dans `stockat` (dépôt privé) : on peut y prendre le Setup pour tester avant de fusionner.
- La version portable n'est plus publiée depuis la 1.4.0 (elle ne se mettait pas à jour toute seule). Une ancienne version portable continue de marcher, sans mise à jour : il suffit d'installer le Setup, qui reprend les mêmes données.
- L'empreinte SHA-512 de l'installateur est vérifiée avant installation : un fichier modifié est refusé.

## Publier

1. Signer les exécutables avec un certificat Authenticode et un horodatage.
2. Calculer les empreintes avec `Get-FileHash dist-exe\*.exe -Algorithm SHA256`.
3. Créer un tag annoté correspondant à la version de `package.json`.
4. Conserver les exécutables, les empreintes et les notes de version ensemble.

La signature Authenticode nécessite un certificat détenu par l'éditeur. Une version non signée peut déclencher Microsoft SmartScreen.

Les contrôles GitHub Actions reproduisent `npm ci` puis `npm run check` sur Windows, et fabriquent les exécutables (job « Installateur Windows »). Le Setup est publié dans la release GitHub dont le tag est la version de `package.json`.
