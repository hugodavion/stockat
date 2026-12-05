# Contribuer à Stockat

Merci de votre intérêt pour Stockat !

## Prérequis

- Node.js 20+
- npm 10+

## Démarrer

```bash
npm ci
npm run dev          # Interface navigateur
npm run dev:desktop  # Fenêtre Electron
```

## Avant d'ouvrir une Pull Request

Exécutez la vérification complète du projet :

```bash
npm run check
```

Cette commande vérifie :
1. `npm run lint` et `npm run lint:electron`
2. `npm run typecheck` (`next typegen && tsc --noEmit`)
3. `npm run test` (Vitest)
4. `npm run build` (export Next.js)
5. `npm audit --omit=dev --audit-level=high`

## Conventions

- Garder les commits petits, clairs et ciblés.
- Ajouter ou mettre à jour des tests unitaires pour toute nouvelle règle métier ou correction de bug.
- Préserver la compatibilité des sauvegardes JSON et des migrations IndexedDB (`src/lib/db.ts`).
