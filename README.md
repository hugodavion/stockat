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
- **Accès téléphone et tablette (Wi-Fi local)** : interface complète accessible depuis un navigateur sur le réseau local (optionnel, appairage QR code / PIN, session 30 jours révocable), tant que Stockat tourne sur le PC.
- **Boutique en ligne (optionnel)** : connecteur générique *Stockat Web Sync v1* pour publier des articles et récupérer des réservations/ventes depuis un site externe compatible, chiffré localement.
- **Stock & mouvements** : stock d'ouverture, achats/ventes à l'unité ou en lot, dépôt-vente, blocage des sorties sur stock insuffisant, annulation traçable.
- **Documents & suivi financier** : bons de vente numérotés, bons de dépôt, livre des recettes, registre des achats, paiement multi-moyens, CA HT/TTC, TVA (y compris TVA sur la marge et franchise en base) et SIREN/SIRET.
- **Données & sauvegardes** : import CSV/Excel, export Excel, sauvegarde automatique JSON dans `Documents\Stockat\sauvegardes` et copie sur clé USB.
- **Personnalisation** : identité de la boutique, coordonnées et thèmes de couleurs.

*Stockat est un outil de suivi interne local : ce n'est pas un logiciel de caisse certifié, ni un logiciel de facturation électronique ou de comptabilité.*

---

## Téléphone et tablette (Wi-Fi local)

Activez l'option dans **Réglages → Téléphone et tablette** (désactivée par défaut, avec démarrage automatique et option anti-mise en veille du PC). Stockat ouvre un serveur HTTP local sur le port `47322` (adresses privées/RFC 1918 et Tailscale uniquement) protégé par appairage **QR code ou code PIN à 6 chiffres**.

- Les données restent **uniquement sur le PC** : les téléphones et tablettes exécutent leurs lectures et écritures via la base unique du PC et reçoivent les mises à jour en direct.
- Chaque session est stockée sous forme de hachage SHA-256 (30 jours glissants) et **révocable en un clic** depuis le PC.
- Les opérations sensibles (`Restaurer`, `Tout effacer`) restent réservées au PC.

---

## Boutique en ligne (protocole ouvert)

Stockat inclut un connecteur générique **Stockat Web Sync v1** (désactivé par défaut) permettant de relier un site vitrine ou e-commerce externe sans modifier Stockat :

- Configurez l'URL HTTPS de l'API (ex. `https://mon-site.fr/api/stockat`) et sa clé API dans **Réglages → Boutique en ligne** (clé chiffrée via `safeStorage` côté Electron, jamais exportée dans les sauvegardes).
- Publiez des articles individuellement ou en masse depuis **Articles**, puis synchronisez stock, photos et commandes web automatiquement (après chaque modification locale et de façon périodique) avec gestion des conflits.
- Spécification complète du protocole pour développeurs : [docs/web-sync-api.md](docs/web-sync-api.md).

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
