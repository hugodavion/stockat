# Stockat

[![Contrôles](https://github.com/hugodavion/stockat/actions/workflows/ci.yml/badge.svg)](https://github.com/hugodavion/stockat/actions/workflows/ci.yml)
[![Releases](https://img.shields.io/github/v/release/hugodavion/stockat?label=Windows%20Setup)](https://github.com/hugodavion/stockat/releases/latest)
[![Licence GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

![Interface de Stockat](docs/screenshot.png)

Logiciel Windows **100 % local** pour le suivi d'une petite activité d'achat-revente (meubles, brocante, dépôt-vente, boutique). Il gère le catalogue, le stock, les achats, les ventes, le livre des recettes, les clients, les fournisseurs et la marge — **sans aucun cloud ni abonnement**.

> **Télécharger l'installateur Windows (x64)** : [Dernière version dans GitHub Releases](https://github.com/hugodavion/stockat/releases/latest)

---

## Fonctionnalités principales

- **Catalogue & rayons** : articles avec référence, rayon, photo, description, prix d'achat et de vente.
- **Photo depuis le téléphone** : envoi direct sur le Wi-Fi local (QR code), sans câble ni service tiers.
- **Stock & mouvements** : stock d'ouverture, achats/ventes à l'unité ou en lot, dépôt-vente, blocage des sorties sur stock insuffisant, annulation traçable.
- **Documents & suivi financier** : bons de vente numérotés, bons de dépôt, livre des recettes, registre des achats, paiement multi-moyens, CA HT/TTC, TVA (y compris TVA sur la marge et franchise en base) et SIREN/SIRET.
- **Saisie rapide** : saisie en langage naturel relue avant enregistrement.
- **Données & sauvegardes** : import CSV/Excel, export Excel, sauvegarde automatique JSON dans `Documents\Stockat\sauvegardes` et copie sur clé USB.
- **Personnalisation** : identité de la boutique, coordonnées et thèmes de couleurs.

*Stockat est un outil de suivi interne local : ce n'est pas un logiciel de caisse certifié, ni un logiciel de facturation électronique ou de comptabilité.*

---

## Architecture & Stack

| Couche | Technologies |
|---|---|
| **Interface** | Next.js 16 (export statique), React 19, TypeScript, Tailwind CSS v4 |
| **Desktop** | Electron 44 (`electron-builder`, `@electron/fuses`, mises à jour auto) |
| **Base locale** | IndexedDB via Dexie 4 + copies JSON automatiques sur disque |
| **Qualité** | ESLint 9, TypeScript strict, Vitest + Testing Library + smoke test packagé |

---

## Développement local

Prérequis : **Node.js 20+** et **npm 10+**. Aucune variable d'environnement n'est requise (voir `.env.example`).

```powershell
npm ci
npm run check
```

Commandes utiles :

- `npm run dev` : interface web en développement (`http://localhost:3000`)
- `npm run dev:desktop` : fenêtre Electron en développement
- `npm run test` : suite de tests unitaires Vitest
- `npm run check` : lint + lint Electron + typecheck + tests + build + `npm audit`
- `npm run dist` : génère l'installateur Windows x64 dans `dist-exe/`

---

## Livraison & mises à jour Windows

Les installateurs (`Stockat-<version>-Setup-x64.exe`) et les métadonnées de mise à jour automatique (`latest.yml`) sont publiés dans les [Releases de ce dépôt](https://github.com/hugodavion/stockat/releases). Une mise à jour conserve intégralement les données locales.

Voir [RELEASE.md](RELEASE.md) et [CHANGELOG.md](CHANGELOG.md) pour la procédure de publication et l'historique des versions.

---

## Sécurité & contribution

- Confidentialité & modèle local-first : voir [SECURITY.md](SECURITY.md).
- Contribuer au projet : voir [CONTRIBUTING.md](CONTRIBUTING.md).
- Licence : [GNU GPL-3.0](LICENSE) — © 2026 Hugo Davion.
