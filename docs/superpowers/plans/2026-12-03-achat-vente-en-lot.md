# Achat et vente en lot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Buy several objects for one total price (one form creating one article and one purchase per object, the price split between them) and sell several articles for one global price.

**Architecture:** A lot is only a tag: optional `Movement.lotId` (no index, so no new DB version) shared by the purchases of one lot. A pure splitter in `src/lib/lots.ts` spreads a total in cents; `saveLotPurchase` in `src/lib/lotPurchase.ts` writes everything in one transaction. The lot sale reuses `saveSale`, whose line prices come from the splitter.

**Tech Stack:** TypeScript, React 19, Dexie, Vitest (jsdom + fake-indexeddb).

**Spec:** `docs/superpowers/specs/2026-12-03-achat-vente-en-lot-design.md`

## Global Constraints

- No DB version change; `lotId?: string` on `Movement` is not indexed. Old backups have no `lotId` and restore unchanged (`normalizeMovement` already spreads unknown fields).
- Every object keeps its own purchase line and its own `registerNumber` in the purchase register.
- Split = proportional to the planned sale prices; all equal when they are all 0. Sum of parts = total, to the cent.
- Logic in `src/lib/` with tests; UI text in French; code and comments in English.
- This ships in 1.5.0 (no version bump; add to the 1.5.0 CHANGELOG entry). Run `npm run check` before calling it done.

## Review Focus

1. **Lines with a quantity > 1** — a unit price must be a whole number of cents, so the split may not hit the total exactly: the gap goes to a quantity-1 line when there is one; otherwise the form shows the remaining gap and refuses to save. (Task 1 test `reporte l'ecart sur une ligne de quantite 1`, Task 1 test `signale un ecart impossible a placer`.)
2. **Two lot purchases or a lot and a normal purchase at the same time** — register numbers and references must stay unique: both are computed inside the write transaction. (Task 2 test `numerote et reference chaque objet a la suite`.)
3. **A total of 0 € (gift, clearance for free)** — allowed: each object gets a 0 € purchase. (Task 2 test.)
4. **Voiding one object of a lot** — only that purchase is voided; the register mention of the other objects then counts only the non-voided ones. (Task 3 test.)
5. **A lot sale with a delivery fee or a reservation deposit** — unchanged: the global price only replaces the line prices, delivery and deposit work as before. (Covered by existing `saveSale` tests; checked in the browser in Task 5.)

---

### Task 1: Price splitter

**Files:**
- Create: `src/lib/lots.ts`, `src/lib/lots.test.ts`

**Interfaces:**
- Produces:
  - `splitTotal(totalCents: number, weights: number[]): number[]` — integer parts, sum = `totalCents`, largest-remainder method; all weights ≤ 0 → equal weights. Negative total throws `Error("Le prix total doit être positif ou nul.")`.
  - `splitUnitPrices(totalCents: number, lines: { weightCents: number; quantity: number }[]): { unitCents: number[]; gapCents: number }` — splits the total between lines (weight = `weightCents × quantity`), then unit price = round(line part / quantity); the difference with the total is moved onto the first quantity-1 line (by order) if any; `gapCents` = total − Σ(unit × quantity) after that (0 when exact).

- [ ] **Step 1: Write failing tests** (`// @vitest-environment node`):
  - `reparti selon les prix prevus`: `splitTotal(60000, [30000, 10000, 20000])` → `[30000, 10000, 20000]`; `splitTotal(10000, [1, 1, 1])` → sums to 10000, values `[3334, 3333, 3333]`.
  - `reparti a parts egales sans prix prevus`: `splitTotal(1000, [0, 0, 0, 0])` → `[250, 250, 250, 250]`.
  - `accepte un lot gratuit`: `splitTotal(0, [5, 5])` → `[0, 0]`; `splitTotal(-1, [1])` throws.
  - `reporte l'ecart sur une ligne de quantite 1`: `splitUnitPrices(10000, [{weightCents: 1000, quantity: 3}, {weightCents: 1000, quantity: 1}])` → unit × quantity sums to 10000 and `gapCents` 0.
  - `signale un ecart impossible a placer`: `splitUnitPrices(1000, [{weightCents: 100, quantity: 3}])` → `{ unitCents: [333], gapCents: 1 }`.
- [ ] **Step 2: Run** `npx vitest run src/lib/lots.test.ts` — FAIL.
- [ ] **Step 3: Implement** (comment the remainder method and why the gap goes to a quantity-1 line).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: split a lot price between its objects`

### Task 2: Save a lot purchase

**Files:**
- Modify: `src/lib/types.ts` (`Movement.lotId?: string` with a one-line comment), `src/lib/movements.ts` (export `partySnapshot`, `cleanSellerId`, `validPayment`; no behaviour change)
- Create: `src/lib/lotPurchase.ts`, `src/lib/lotPurchase.test.ts`

**Interfaces:**
- Consumes: `splitUnitPrices` (Task 1), `suggestReference(category, references)` (`src/lib/reference.ts`), `nextRegisterNumber` (`src/lib/purchaseRegister.ts`), `partySnapshot("fournisseur", name, sellerId)`, `cleanSellerId`, `validPayment`, `validDate`-like check (reuse the existing one in movements.ts by exporting it if needed).
- Produces:
  ```ts
  export type LotLineInput = { name: string; category: string; salePrice: number; quantity: number; unitCost?: number };
  export type SaveLotPurchaseInput = {
    date: string; party: string; sellerId?: SellerIdentity; paymentMethod?: PaymentMethod;
    total: number; note?: string; lines: LotLineInput[];
  };
  export async function saveLotPurchase(input: SaveLotPurchaseInput): Promise<string>; // returns the lotId
  ```
  `unitCost` (euros), when given on every line, is used as is (prices adjusted by hand in the form) and must add up to `total`; otherwise the split of Task 1 is used. Errors (French): no line → « Ajoutez au moins un objet. »; empty name → « Chaque objet doit avoir un nom. »; quantity not a positive integer → « Chaque quantité doit être un entier supérieur à zéro. »; hand prices not adding up or a split gap ≠ 0 → « La somme des prix d’achat doit faire exactement le prix total. ».
- One `rw` transaction on products, movements, parties: each product gets `initialStock: 0`, `status: "en_stock"`, `purchasePrice` = unit cost, `salePrice`, a reference from `suggestReference` over existing references plus those made earlier in the same lot; each purchase movement copies the seller snapshot, `sellerId`, `paymentMethod`, `date`, `note`, gets `registerNumber` = previous + 1 and the same `lotId` (`newId()`). Then `bumpInventory()`.

- [ ] **Step 1: Write failing tests** (fake-indexeddb, same setup as `movements.test.ts`):
  - `cree une fiche et un achat par objet`: total 600 €, 3 lines (sale prices 300/100/200) → 3 products, 3 `entree`/`achat` movements with `unitPriceCents` 30000/10000/20000, same `lotId`, same `party` and `sellerId.documentNumber`.
  - `numerote et reference chaque objet a la suite`: one existing purchase with `registerNumber: 4` and product `TBL-001`; lot with two « Table » lines → register numbers 5 and 6, references `TBL-002` and `TBL-003` (use the category whose prefix is TBL — check `referencePrefix`).
  - `accepte un lot gratuit`: total 0 → movements at 0.
  - `garde les prix ajustes a la main`: `unitCost` 50/550 for total 600 → those prices; 50/500 → throws the sum message, nothing written (`db.products.count()` unchanged).
  - `refuse un lot vide ou un objet sans nom`.
- [ ] **Step 2: Run** `npx vitest run src/lib/lotPurchase.test.ts` — FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** it plus `npx vitest run src/lib/movements.test.ts src/lib/backup.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat: record a lot purchase in one go`

### Task 3: Lot mention in the purchase register

**Files:**
- Modify: `src/lib/purchaseRegister.ts` (`buildRegister`), `src/lib/purchaseRegister.test.ts`

**Interfaces:**
- Consumes: `Movement.lotId`.
- Produces: in `buildRegister`, the `description` of a purchase with a `lotId` ends with ` — Lot du JJ/MM/AAAA : n objets, X € au total` where n = number of non-voided purchases with that `lotId`, X = Σ their `unitPriceCents × quantity`, formatted with `money()` from `src/lib/format.ts`, date = the purchase date (`formatDate`).

- [ ] **Step 1: Write failing tests**: two purchases with the same `lotId` (30000 and 10000 cents) → both descriptions contain `Lot du` and `2 objets` and the money string of 400; void one → the other shows `1 objet` (singular) and 300.
- [ ] **Step 2: Run** `npx vitest run src/lib/purchaseRegister.test.ts` — FAIL.
- [ ] **Step 3: Implement** (precompute a map lotId → {count, cents} once).
- [ ] **Step 4: Run** — PASS, plus `src/lib/registerArchive.test.ts`.
- [ ] **Step 5: Commit** `feat: show the lot in the purchase register`

### Task 4: « Achat en lot » window

**Files:**
- Create: `src/components/LotPurchaseForm.tsx`
- Modify: `src/components/InventoryProvider.tsx` (context: `lotPurchaseOpen: boolean`, `openLotPurchase(): void`, `closeLotPurchase(): void`, same pattern as `openMovement`), `src/components/AppShell.tsx` (render `<LotPurchaseForm />` next to `<MovementForm />`), `src/components/MovementForm.tsx` (purchase mode: a link-button « Plusieurs objets pour un seul prix ? Achat en lot » that closes the window and opens the lot one), `src/components/RegistreView.tsx` (button « Achat en lot » next to « Achat »)

**Interfaces:**
- Consumes: `saveLotPurchase`, `LotLineInput` (Task 2), `splitUnitPrices` (Task 1), the seller fields and `SellerIdentity` inputs of `MovementForm` (copy their layout), categories from settings like `ProductForm`.

- [ ] **Step 1: Build the form** in a `Modal` titled « Achat en lot », hint « Un seul prix pour plusieurs objets (débarras, succession). Chaque objet aura sa fiche et sa ligne au registre. »:
  - top: Vendeur, Adresse, pièce d'identité (same fields as the purchase window), Date, Règlement, « Prix total payé »;
  - one row per object: Nom, Catégorie (select), Prix de vente prévu, Qté, « Part du prix » (prefilled from `splitUnitPrices`, editable; once a part is edited by hand, the parts stop being recomputed and the form shows « Écart : X € » until the sum matches); « + Ajouter un objet » (starts with 2 empty rows), « Retirer » per row;
  - footer: « Enregistrer le lot » disabled while an error or a gap remains; errors from `saveLotPurchase` shown like the other forms.
- [ ] **Step 2: Wire** the context, AppShell, MovementForm link and RegistreView button.
- [ ] **Step 3: Run** `npm run typecheck` and `npx eslint` on the changed files — clean.
- [ ] **Step 4: Check in the browser** (`/registre`): a lot of 3 objects for 600 € with a seller and ID → 3 articles in Articles with purchase prices summing to 600, 3 register lines with consecutive numbers and the lot mention; hand-editing one part shows the gap and blocks saving until fixed.
- [ ] **Step 5: Commit** `feat: lot purchase window`

### Task 5: Lot sale in the sale window

**Files:**
- Modify: `src/components/SaleForm.tsx`

**Interfaces:**
- Consumes: `splitUnitPrices` (Task 1); existing `lines` state (`{ key, productId, quantity, unitPrice }`) and `rows` for each product's `salePrice`.

- [ ] **Step 1:** With 2 lines or more, show a checkbox « Prix global pour ces articles ». Checked: a « Prix global » amount field; each line's `unitPrice` is recomputed from `splitUnitPrices(global × 100, lines.map(l => ({ weightCents: salePrice × 100, quantity })))` whenever the global price, the lines or their quantities change; the per-line price inputs stay editable (editing one unticks the checkbox, the global field disappears). A non-zero `gapCents` shows « Écart : X € — ajustez un prix » and disables saving.
- [ ] **Step 2: Run** `npm run typecheck` and lint — clean.
- [ ] **Step 3: Check in the browser**: two chairs (salePrice 60 and 40) sold for a global 80 € → lines 48 € and 32 €, total 80 €, one receipt; with a delivery fee the total due includes it.
- [ ] **Step 4: Commit** `feat: sell several articles for one global price`

### Task 6: Release notes and full check

**Files:**
- Modify: `CHANGELOG.md` (1.5.0 entry, new « Achats et ventes en lot » paragraph)

- [ ] **Step 1:** CHANGELOG lines in French: « Achat en lot » (one price for several objects, each with its own article and register line, price split by planned sale price, adjustable), « Vente en lot » (one global price in the sale window).
- [ ] **Step 2: Run** `npm run check` — all green.
- [ ] **Step 3: Commit** `docs: lot buying and selling in the 1.5.0 notes`
