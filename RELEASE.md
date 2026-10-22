# Procédure de livraison

## Préparer

1. Installer Node.js 20 ou supérieur et npm 10 ou supérieur.
2. Partir d'un arbre Git propre.
3. Exécuter `npm ci`.
4. Exécuter `npm run check`.
5. Exécuter `npm run dist`.

`npm run check` génère les types Next.js (`next typegen`) avant le contrôle TypeScript, pour qu'un clone neuf passe les mêmes contrôles.

## Vérifier

- Installer le nouvel exécutable par-dessus la version précédente.
- Vérifier que le registre existant est conservé (profil `%AppData%\Le Comptoir`, base IndexedDB `comptoir-atelier`).
- Vérifier que le premier lancement demande uniquement le nom de la boutique, sans catalogue d'exemple.
- Tester hors connexion : lancement, article avec référence saisie, entrée, vente, bon et annulation.
- Vérifier qu'un nouveau bon porte un numéro `INV-`, et qu'un ancien numéro `LC-` n'est pas modifié.
- Restaurer une sauvegarde v2 puis une sauvegarde v3.
- Vérifier la sauvegarde dans `Documents\Stockat\sauvegardes`.
- Tester un dossier externe, puis son retrait pendant une sauvegarde.
- Tester le compte Windows standard et un chemin contenant des accents.
- Vérifier installation, désinstallation et version portable sur Windows x64.

## Publier

1. Signer les exécutables avec un certificat Authenticode et un horodatage.
2. Calculer les empreintes avec `Get-FileHash dist-exe\*.exe -Algorithm SHA256`.
3. Créer un tag annoté correspondant à la version de `package.json`.
4. Conserver les exécutables, les empreintes et les notes de version ensemble.

La signature Authenticode nécessite un certificat détenu par l'éditeur. Une version non signée peut déclencher Microsoft SmartScreen.

Les contrôles GitHub Actions reproduisent `npm ci` puis `npm run check` sur Windows, et fabriquent les exécutables (job « Installateur Windows »). Les Setup et Portable sont joints au run, rubrique Artifacts, et publiés dans la préversion GitHub `v1.0.0-rc.2`.
