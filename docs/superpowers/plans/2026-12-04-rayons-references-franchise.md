# Rayons, références, franchise et tableau des articles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask the VAT franchise once, print the SIREN, add a table view of articles, help with references, group categories into rayons (Meubles / Vêtements), and make the Dépôt-vente tab permanent.

**Architecture:** Everything new is a setting or a pure function in `src/lib/` (no new Dexie version). A product's rayon is derived from its category through `Settings.categoryRayons`; nothing is written on products. Components only read these functions.

**Tech Stack:** TypeScript, React (Next.js static export), Dexie, Vitest + jsdom + fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-04-rayons-references-franchise-design.md` (read its « Précisions après relecture »: they are binding).

## Global Constraints

- No new `this.version(n)`; new fields are settings or non-indexed.
- A shop with one rayon that touches nothing sees no change, except the Dépôt-vente tab now always shown and the VAT question asked once.
- Never rewrite a product's category, a sale, or refuse an old backup (v2–v5).
- Only a duplicate reference blocks a save (as today); formats only warn.
- Default rayon name: `Meubles`. Clothing rayon: `Vêtements` with categories `Haut`, `Pantalon`, `Jupe`, `Robe`, `Veste / Manteau`, `Chaussures`, `Sac`, `Accessoire`. Max 10 rayons, 40 chars per name.
- French user text, English code and comments; logic in `src/lib` with tests.
- CHANGELOG entries go in the existing 1.5.0 section (not released yet).
- `npm run check` exit 0 before the last commit.

## Review Focus

- A category renamed in Réglages: its rayon follows it, and its articles stay in the same rayon.
- A reference suggestion when the same « M » series is used in two rayons: never a number already taken anywhere (archived and consigned pieces included).
- A depositor with pieces in both rayons: the Vêtements tab lists only clothes, but « à reverser » and the printed statement cover every piece.
- Restoring a backup without the new settings: `vatAsked` kept from the current shop, `articlesView` kept, all categories in Meubles.
- A product whose category is not in the settings list: shown in the first rayon, editable without losing its category.

---

### Task 1: New settings and their backups

**Files:** Modify `src/lib/types.ts` (`Settings`), `src/lib/settings.ts` (merge/normalize), `src/lib/backup.ts` (settings validation, export, restore); Test `src/lib/settings.test.ts` (or the existing settings test file), `src/lib/backup.test.ts`.

**Interfaces — Produces:**
- `Settings.vatAsked?: 1`, `Settings.articlesView?: "cartes" | "tableau"`, `Settings.rayons?: string[]`, `Settings.categoryRayons?: Record<string, string>`.
- In `saveSettings` merge: `vatAsked` via `flag`-like 1/absent; `articlesView` kept only if `"tableau"` (absent = cartes); `rayons` cleaned with `cleanCategory`, deduplicated case-insensitively, max 10, dropped when empty or exactly `["Meubles"]`; `categoryRayons` keeps only string → string entries whose rayon is in `rayons` (dropped when empty). All four left out when empty, like the other optional settings.

- [ ] Step 1: tests — `saveSettings({ rayons: [" Meubles ", "meubles", "Vêtements"] })` stores `["Meubles", "Vêtements"]`; 11 rayons → 10; `categoryRayons: { Robe: "Vêtements", Table: "Inconnu" }` keeps only `Robe`; `articlesView: "cartes"` not stored. Backup: export does not contain `articlesView`; a backup holding `rayons` / `categoryRayons` restores them; `rayons: "x"` or `categoryRayons: []` → rejects « réglages »; restoring a backup without `vatAsked` keeps the current shop's `vatAsked: 1` (any format version); restoring keeps the current `articlesView`; an old v5 backup restores with products keeping their category.
- [ ] Step 2: run `npx vitest run src/lib/backup.test.ts src/lib/settings.test.ts` — Expected: FAIL.
- [ ] Step 3: implement (restore: after building `settings`, `if (current?.vatAsked && !settings.vatAsked) settings.vatAsked = 1`; `articlesView` = current's).
- [ ] Step 4: run — Expected: PASS. Commit `feat: settings for rayons, table view and the VAT question`.

### Task 2: Rayons rules

**Files:** Create `src/lib/rayons.ts`, `src/lib/rayons.test.ts`.

**Interfaces — Produces:**
- `DEFAULT_RAYON = "Meubles"`, `CLOTHING_RAYON = "Vêtements"`, `CLOTHING_CATEGORIES: string[]` (the 8 names of Global Constraints).
- `rayonList(settings): string[]` — `settings.rayons` or `["Meubles"]`.
- `rayonOf(category: string, settings): string` — `categoryRayons[category]` if in the list, else first rayon (case-insensitive match on the category name).
- `categoriesOf(rayon: string, settings, products: { category: string }[]): string[]` — `categoryList(settings, products)` filtered by `rayonOf`.
- `withClothingRayon(settings): Pick<Settings, "rayons" | "categories" | "categoryRayons">` — adds `Vêtements` (and `Meubles` first if absent), appends missing clothing categories to the category list (starting from `categoryList(settings)`), maps them to `Vêtements`. Idempotent.
- `renameRayon(settings, from, to)`, `removeRayon(settings, name)` (only when no category is mapped to it; else throws « Ce rayon contient encore des catégories. »), `moveCategory(settings, category, rayon)`, `renameCategoryRayon(settings, from, to)` — each returns the partial settings to save.

- [ ] Step 1: tests — no settings: `rayonList` = `["Meubles"]`, `rayonOf("Table")` = `Meubles`, `rayonOf("Inconnue")` = `Meubles`; after `withClothingRayon`: `rayonOf("Robe")` = `Vêtements`, `categoriesOf("Vêtements")` = the 8 names, calling it twice gives the same result, `Table` stays in Meubles; `renameCategoryRayon` moves the mapping of `Robe` to `Robe longue`; `removeRayon` of a non-empty rayon throws; a product with category `Pull` absent from settings lands in `Meubles`.
- [ ] Step 2: run `npx vitest run src/lib/rayons.test.ts` — Expected: FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run — PASS. Commit `feat: rules for rayons`.

### Task 3: Reference helpers and their use

**Files:** Modify `src/lib/reference.ts`, `src/components/ProductForm.tsx` (reference field), `src/lib/lotPurchase.ts`, `src/lib/deposits.ts`; Test `src/lib/reference.test.ts`.

**Interfaces:** Consumes `rayonOf` (Task 2). Produces:
- `nextReference(products: Pick<Product, "reference" | "category" | "createdAt">[], rayon: string, category: string, settings, taken: string[] = []): string` — rule of the spec § 5 and Précision 2: format from the most recent product of the rayon; highest number of that format over **all** `products` plus `taken`; keep the digit count (`V-009` → `V-010`); fall back to `suggestReference(category, all references + taken)`.
- `lastReference(products, rayon, settings): { reference: string; name: string; createdAt: string } | null`.
- `referenceOwner(products, reference, exceptId?): Product | undefined` — same comparison as the save (`normalizeReference`).

- [ ] Step 1: tests — last Meubles product `TBL-004` (category Table) → new Chaise gives `CHS-001` (category scheme kept); last `M245` → `M246`; a `M250` archived or consigned in Vêtements → Meubles suggests `M251`; `V-009` → `V-010`; empty rayon → category suggestion; `taken: ["M246"]` → `M247`; `referenceOwner(products, " m245 ")` finds the M245 product, `exceptId` of that product → undefined; `lastReference` returns the most recent of the rayon only.
- [ ] Step 2: run `npx vitest run src/lib/reference.test.ts` — FAIL.
- [ ] Step 3: implement; `ProductForm` suggests with `nextReference` for the chosen rayon/category, shows under the field « Dernière référence : M245 (Buffet chêne), le 1er décembre » (`formatDateLong` or the project's date helper) and, while typing, « Déjà utilisée par « Buffet chêne ». » from `referenceOwner`; lot purchase and deposits call `nextReference` with the references already given in the same entry as `taken`.
- [ ] Step 4: `npm test` — green. Commit `feat: reference suggestions follow the shop's own numbering`.

### Task 4: SIREN on printed documents

**Files:** Create `src/lib/legalId.ts`, `src/lib/legalId.test.ts`; Modify `src/components/ReceiptPrint.tsx:113`, `src/components/DepositPrint.tsx:79`, `src/components/ReceiptsBookView.tsx:181`, `src/components/RegistreView.tsx:171`, `src/components/settings/IdentityForm.tsx:64`.

**Interfaces — Produces:** `legalIdLine(siret: string | undefined): string` (empty for empty input); `legalIdWarning(siret: string): string` (empty when 0, 9 or 14 digits, else « Un SIRET a 14 chiffres, un SIREN 9. »).

- [ ] Step 1: tests — `"12345678900012"` and `"123 456 789 00012"` → `"SIREN 123 456 789 · SIRET 123 456 789 00012"`; `"123456789"` → `"SIREN 123 456 789"`; `"ABC 12"` → `"SIRET ABC 12"`; `""` → `""`; warning for `"1234"`, none for 9/14 digits.
- [ ] Step 2: run — FAIL. Step 3: implement and use it in the 4 prints (receipt keeps the SIRET frozen on the sale); the field label becomes « SIRET ou SIREN », hint « 14 chiffres (SIRET) ou 9 chiffres (SIREN) », warning shown under the field.
- [ ] Step 4: `npm test` — green. Commit `feat: SIREN on receipts and printed documents`.

### Task 5: VAT question asked once

**Files:** Create `src/lib/vatQuestion.ts`, `src/lib/vatQuestion.test.ts`, `src/components/VatQuestion.tsx`; Modify `src/components/Onboarding.tsx`, `src/components/DashboardView.tsx`.

**Interfaces — Produces:**
- `type VatAnswer = "franchise" | "normale" | "marge"`; `vatAnswerSettings(answer): Partial<Settings>` — franchise `{ vatExempt: true, vatRate: 0, vatMarginScheme: false, vatAsked: 1 }` (same as `VatForm`), normale `{ vatExempt: false, vatMarginScheme: false, vatAsked: 1 }`, marge `{ vatExempt: false, vatMarginScheme: true, vatAsked: 1 }`.
- `needsVatQuestion(settings): boolean` — false when `vatAsked`, `vatExempt` or `vatMarginScheme` is set (Précision 5).
- `VatQuestion({ onAnswered })`: the three buttons « Non, TVA non applicable (franchise) », « Oui, TVA normale », « Oui, régime de la marge (occasion) ».

- [ ] Step 1: tests — `needsVatQuestion({})` true, `({ vatExempt: true })` false, `({ vatMarginScheme: true })` false, `({ vatAsked: 1 })` false; `vatAnswerSettings("franchise")` equals the object above. Component test: rendering `VatQuestion` and clicking the franchise button calls `saveSettings` with that object (mock `@/lib/db`).
- [ ] Step 2: run — FAIL. Step 3: implement; `Onboarding` shows the question under the shop name (required, saved together with the name); the dashboard shows the card when `needsVatQuestion(settings)`, with « Je verrai plus tard » hiding it until the next start (component state only).
- [ ] Step 4: `npm test` — green. Commit `feat: ask once whether the shop charges VAT`.

### Task 6: Rayons in Réglages, article form, Articles filter, Excel

**Files:** Modify `src/components/settings/CategoriesForm.tsx`, `src/components/ProductForm.tsx` (+ `CategorySelect.tsx` if it owns the list), `src/components/ArticlesView.tsx`, `src/lib/excel.ts`; Test `src/lib/excel.test.ts`, `src/lib/rayons.test.ts` (filter helper).

**Interfaces:** Consumes Task 2. Produces `filterByRayon<T extends { category: string }>(items: T[], rayon: string | "tous", settings): T[]` in `rayons.ts`.

- [ ] Step 1: tests — `filterByRayon` keeps only clothes for `Vêtements`, all for `tous`; Excel Articles sheet has a `Rayon` column with `Vêtements` for a Robe when two rayons exist, and no `Rayon` header with one rayon.
- [ ] Step 2: run — FAIL. Step 3: implement:
  - CategoriesForm: categories listed under their rayon; per category a rayon select (`moveCategory`); add / rename / remove rayon; button « Ajouter le rayon Vêtements » (`withClothingRayon`), hidden once it exists; renaming a category also calls `renameCategoryRayon`.
  - ProductForm: with more than one rayon, a « Rayon » select before the category (initial value `rayonOf(product.category)`), category list = `categoriesOf(rayon)`; one rayon: unchanged.
  - ArticlesView: with more than one rayon, buttons « Tous · Meubles · Vêtements » with counts above the status filters, combined with the other filters.
- [ ] Step 4: `npm test` — green; browser: add the Vêtements rayon, create a Robe, filter. Commit `feat: rayons in settings, article form, articles list and Excel`.

### Task 7: Articles table view

**Files:** Create `src/components/ArticlesTable.tsx`; Modify `src/components/ArticlesView.tsx`, `src/app/globals.css`.

**Interfaces:** Consumes `Settings.articlesView` (Task 1), `rayonOf` (Task 2).

- [ ] Step 1: component test — with `articlesView: "tableau"` the page renders a `table` with headers Référence, Nom, Catégorie, État, Disponible, Prix d'achat, Prix de vente (Rayon only with two rayons) and one row per filtered article; the « Cartes / Tableau » switch saves `articlesView` through `saveSettings`.
- [ ] Step 2: run — FAIL. Step 3: implement; same filtered/sorted list as the cards; row actions Vendre, Fiche and the same « … » menu; purchase price hidden when `hidePurchasePrices`; horizontal scroll on small screens.
- [ ] Step 4: `npm test` — green; browser check of both views. Commit `feat: table view of the articles`.

### Task 8: Permanent Dépôt-vente tab with rayon tabs

**Files:** Modify `src/lib/consignment.ts` (or new `src/lib/depositorGroups.ts`), `src/components/ConsignmentView.tsx`, `src/components/AppShell.tsx:134`, `src/components/ClientsView.tsx:15,266`, `src/components/settings/VatForm.tsx` (remove the « Dépôt-vente » checkbox); Test `src/lib/consignment.test.ts` (or `depositorGroups.test.ts`).

**Interfaces — Produces:** `depositorGroups(products, movements, parties, now): Group[]` (logic moved from `ConsignmentView`, unchanged output: `{ partyId, name, pieces, dueCents }`), and `groupsForRayon(groups, rayon | "tous", settings, showAll): (Group & { otherPieces: number; otherRayons: string[] })[]` — pieces filtered by rayon and by the « en cours » rule, `dueCents` unchanged (all pieces), groups with no visible piece dropped.

- [ ] Step 1: tests — a depositor with a Robe and a Buffet: Vêtements tab lists only the Robe, `dueCents` includes the Buffet owed amount, `otherPieces` 1 and `otherRayons` `["Meubles"]`; `tous` lists both.
- [ ] Step 2: run — FAIL. Step 3: implement; ConsignmentView uses both functions, tabs « Tout · Meubles · Vêtements » (only with two rayons), line « + 1 pièce dans Meubles » under a depositor with `otherPieces`; « Nouveau dépôt » always enabled, the notice about the option removed; the menu link always shown; Clients: depositors always shown and the « Déposant » kind always offered; settings checkbox removed (field still saved and restored as is).
- [ ] Step 4: `npm test` — green. Commit `feat: permanent Dépôt-vente tab, split by rayon`.

### Task 9: Changelog and full check

**Files:** Modify `CHANGELOG.md` (1.5.0 section).

- [ ] Step 1: add paragraphs « Rayons (Meubles, Vêtements…) », « Références », « Articles en tableau », « TVA et SIREN », and the Dépôt-vente line (tab always shown), user-facing French.
- [ ] Step 2: `npm run check` — exit 0. Browser: VAT card answered once; receipt shows SIREN line and « TVA non applicable »; reference hint and duplicate warning; Dépôt-vente tabs.
- [ ] Step 3: commit `docs: changelog for rayons, references, table view, VAT and SIREN`.
