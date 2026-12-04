# Dépôt-vente Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a shop take furniture on consignment, sell it with the normal sale window, count only its commission as revenue and margin, and track what is owed to each depositor.

**Architecture:** A deposited piece is a normal `Product` (quantity 1) with an optional `consignment` field and an `entree`/`depot` movement that gives it a register number. A sale snapshots the shop's commission on the movement (`consignmentCommissionCents`); one pure helper `shopSale(move)` turns such a movement into "the shop's part" and is applied wherever a sale counts as revenue or margin. No new index, so no DB version.

**Tech Stack:** TypeScript, React 19 / Next.js static export, Dexie (IndexedDB), Vitest (jsdom + fake-indexeddb).

**Spec:** `docs/superpowers/specs/2026-12-03-depot-vente-design.md`

## Global Constraints

- No `this.version(n)` change in `db.ts`, no existing record rewritten. New fields are optional and non-indexed.
- Old backups (v2 to v6) must still restore; backup format number unchanged.
- Business logic in `src/lib/` with a `*.test.ts` next to it; UI text in French; code, comments and commits in English.
- Ships in 1.5.0: add a « Dépôt-vente » paragraph to the 1.5.0 entry of `CHANGELOG.md`, French, for the end user. `package.json` stays 1.5.0.
- Everything visible only when `Settings.consignment` is on, except data already recorded (a sold consigned piece keeps counting its commission if the setting is turned off).
- `npm run check` green before the work is called done.

## Review Focus

1. A consigned piece sold below its promised net, shared vs guaranteed: commission 0 vs negative, amount owed price vs net (Task 1 tests).
2. Old data: register numbering of existing purchases unchanged once `depot` movements count in `isPurchase` (Task 2 test).
3. A consigned piece in a multi-line or lot sale (global price split): the commission uses that line's actual price (Task 4 test).
4. Voiding a consigned sale after the depositor was paid is refused; before, the piece is back « en dépôt » (Task 3/4 tests).
5. Receipts book and revenue with a consigned sale plus a normal sale plus delivery: only commission + normal price + delivery (Task 4 test).

---

### Task 1: Types, setting and pure consignment maths

**Files:**
- Modify: `src/lib/types.ts`, `src/lib/settings.ts`
- Create: `src/lib/consignment.ts`, `src/lib/consignment.test.ts`

**Interfaces:**
- Produces (types.ts):
  - `PartyKind = "client" | "fournisseur" | "deposant"`
  - `MovementReason` gains `"depot"` (entree) and `"restitution"` (sortie)
  - `type Consignment = { partyId: string; depositId: string; commissionPercent?: number; netCents?: number; netGuaranteed?: boolean; endDate?: string; paidAt?: string; paidCents?: number; paidMethod?: PaymentMethod; returnedAt?: string }`
  - `Product.consignment?: Consignment`; `Movement.depositId?: string`; `Movement.consignmentCommissionCents?: number` (whole-line commission, TTC, may be negative only for a guaranteed net)
  - `Settings.consignment?: boolean` (saved with `flag(...)` like `closeDays`)
- Produces (consignment.ts):
  - `commissionCents(terms: Pick<Consignment, "commissionPercent" | "netCents" | "netGuaranteed">, priceCents: number): number` — percent: `Math.round(price * pct / 100)`; net shared: `max(0, price - net)`; net guaranteed: `price - net`.
  - `owedCents(terms, priceCents): number` = `priceCents - commissionCents(terms, priceCents)`
  - `type ConsignmentState = "en_depot" | "echu" | "a_reverser" | "reverse" | "rendu"`
  - `consignmentState(product: Product, movements: Movement[], now: Date): ConsignmentState | null` — null when no `consignment`; `rendu` if `returnedAt`; `reverse` if `paidAt`; `a_reverser` if a non-voided `sortie`/`vente` exists; `echu` if `endDate` < local today; else `en_depot`.
  - `saleOwedCents(product, movements): number` — owed for the non-voided sale line (`price − consignmentCommissionCents`), 0 if unsold.
  - `shopSale(move: Movement): Movement` — unchanged when `consignmentCommissionCents` is not a number; otherwise a copy with `unitPriceCents` = commission / quantity, `unitPrice` = that / 100, `unitCostCents` = `unitCost` = `purchaseUnitCostCents` = `restorationUnitCostCents` = 0.
  - `CONSIGNMENT_STATE_LABEL: Record<ConsignmentState, string>` = En dépôt, Contrat échu, À reverser, Reversé, Rendu.

- [ ] **Step 1: Write the failing tests** in `consignment.test.ts`: `commissionCents({commissionPercent:30}, 25000)` → 7500 and `owedCents` → 17500; `{netCents:20000}` at 15000 → 0 / 15000; `{netCents:20000, netGuaranteed:true}` at 15000 → -5000 / 20000; at 26000 shared → 6000. `shopSale` of a line priced 25000 with commission 7500 → unitPriceCents 7500, unitCostCents 0; a movement without the field is returned as is (same object). `consignmentState` for each of the five states (fixed `now`).
- [ ] **Step 2:** `npx vitest run src/lib/consignment.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement types, `flag` for `consignment` in `settings.ts`, and `consignment.ts`. Add `depot: "Dépôt-vente"`, `restitution: "Rendu au déposant"` to `REASON_LABEL` in `categories.ts`, and the new reasons wherever a `Record<MovementReason, …>` forces it (`tsc` tells).
- [ ] **Step 4:** Tests PASS; `npm run typecheck` PASS.
- [ ] **Step 5:** Commit `feat: consignment types and commission maths`.

### Task 2: Register, backups, parties

**Files:**
- Modify: `src/lib/purchaseRegister.ts`, `src/lib/backup.ts`, `src/components/ClientsView.tsx` (kind option and identity fields)
- Test: `src/lib/purchaseRegister.test.ts`, `src/lib/backup.test.ts`

**Interfaces:**
- `isPurchase` true for `entree`/`achat` and `entree`/`depot`. `buildRegister` adds to a deposit's description ` · Dépôt-vente : commission 30 %` or ` · Dépôt-vente : net promis 200,00 €` (+ ` garanti` when `netGuaranteed`), read from the product's `consignment`; the price column shows 0.
- Backup reasons: `entree` adds `depot`, `sortie` adds `restitution`.

- [ ] **Step 1: Failing tests:** (a) movements with three numbered purchases and an unnumbered old purchase: `numberUnnumberedPurchases` and `nextRegisterNumber` give the same results as before when no `depot` exists (pin the current values); (b) a `depot` movement after them gets the next number and its register line carries « Dépôt-vente : commission 30 % »; (c) a backup holding a `depot` and a `restitution` movement and a `deposant` party validates and restores.
- [ ] **Step 2:** Run → (b) and (c) FAIL.
- [ ] **Step 3:** Implement. In `ClientsView` add the « Déposant » kind and show the identity fields for `fournisseur` and `deposant`.
- [ ] **Step 4:** `npx vitest run src/lib/purchaseRegister.test.ts src/lib/backup.test.ts src/lib/migrations.test.ts` PASS.
- [ ] **Step 5:** Commit `feat: deposits in the purchase register and backups`.

### Task 3: Recording deposits, payouts and returns

**Files:**
- Create: `src/lib/deposits.ts`, `src/lib/deposits.test.ts`

**Interfaces:**
- `type DepositLineInput = { name: string; category: string; salePrice: number; commissionPercent?: number; net?: number; netGuaranteed?: boolean }`
- `type SaveDepositInput = { date: string; party: string; sellerId?: SellerIdentity; endDate?: string; note?: string; lines: DepositLineInput[] }`
- `saveDeposit(input): Promise<string>` (returns `depositId`) — one `rw` transaction on products, movements, parties, settings, modelled on `saveLotPurchase`: finds or creates the party as kind `deposant` (stores `identity`), creates per line a product (`purchasePrice` 0, `initialStock` 0, `suggestReference`, `consignment` filled) and an `entree`/`depot` movement (quantity 1, `unitPrice` 0, consecutive `registerNumber`, `sellerId`, party snapshot, `depositId`, settings snapshots as `saveMovement` does).
  Errors: « Indiquez le déposant. », « Ajoutez au moins un meuble. », « Chaque meuble doit avoir un nom. », « Chaque meuble doit avoir un prix de vente. », « Indiquez une commission ou un net pour chaque meuble. » (exactly one; percent 0–100; net ≥ 0 and ≤ sale price).
- `recordPayout(productId: string, cents: number, method?: PaymentMethod, now?: Date): Promise<void>` — only when state is `a_reverser`, else throws « Ce meuble n'est pas à reverser. ».
- `cancelPayout(productId: string): Promise<void>` — clears `paidAt`, `paidCents`, `paidMethod`.
- `returnToDepositor(productId: string, now?: Date): Promise<void>` — only `en_depot`/`echu`: adds a `sortie`/`restitution` movement (quantity 1), sets `returnedAt`, archives the product (`archived: 1`).

- [ ] **Step 1: Failing tests:** two-line deposit creates 2 products and 2 numbered `depot` movements sharing a `depositId`, a `deposant` party with identity, stock 1 each; each validation message; payout refused before a sale, accepted after one (state `reverse`), cancelled back to `a_reverser`; return sets `rendu`, stock 0, archived.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: record deposits, payouts and returns`.

### Task 4: Selling a consigned piece

**Files:**
- Modify: `src/lib/sales.ts`, `src/lib/stock.ts` (`saleRevenue`), `src/lib/margin.ts` (`saleMargins`), `src/lib/receiptsBook.ts` (`ttcCents`), `src/components/CaView.tsx` (lines ~49 and ~102 and its `splitMovementMoney` totals)
- Test: `src/lib/sales.test.ts`, `src/lib/receiptsBook.test.ts`, `src/lib/margin.test.ts` (or `consignment.test.ts`)

**Interfaces:**
- `saveSale`: for a product with `consignment`, the movement gets `consignmentCommissionCents = commissionCents(terms, line price cents × quantity)` and zero purchase/restoration costs. It refuses a consigned product already returned (« Ce meuble a été rendu au déposant. »).
- `voidSale`: refuses when any line's product has `consignment.paidAt` — « Le déposant a déjà été payé pour ce meuble : annulez d'abord le reversement. ».
- `saleRevenue`, `saleMargins`, receipts-book `ttcCents` and `CaView` totals read `shopSale(move)`. The customer receipt (`receipt.ts`) keeps the full price.

- [ ] **Step 1: Failing tests:** a sale of a 30 % piece at 250 € and a normal 100 € article with 20 € delivery: movement commission 7500; receipts-book line 75 + 100 + 20 = 195 €; `saleRevenue` 75; `saleMargins(...).ttc` 75 and `.ht` 62,50 at 20 % VAT. Two consigned pieces at a global price: each commission uses its split price. `voidSale` refused after `recordPayout`, accepted before (state back to `en_depot`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` PASS (whole suite: revenue code is shared).
- [ ] **Step 5:** Commit `feat: count only the commission on consigned sales`.

### Task 5: Dépôt-vente tab and setting

**Files:**
- Create: `src/app/depot-vente/page.tsx`, `src/components/ConsignmentView.tsx`, `src/components/DepositForm.tsx`
- Modify: `src/components/AppShell.tsx` (link « Dépôt-vente » just before « Réglages », only when `settings?.consignment`), the settings form that holds the « Figer les journées » checkbox (new checkbox « Dépôt-vente » with a one-line help), `src/components/ProductTable`/article card (badge « Dépôt »), `ProductForm` (read-only « Dépôt » block: depositor, commission or net), `SaleForm` (warning under a consigned line priced below its net: « Sous le net promis (X €) : le déposant reçoit le prix payé. » or « … : la boutique paie la différence (net garanti). »), `src/lib/receipt.ts` (line « Article vendu en dépôt-vente » under a consigned item).

**Interfaces:** consumes Task 1 (`consignmentState`, `CONSIGNMENT_STATE_LABEL`, `saleOwedCents`) and Task 3 (`saveDeposit`, `recordPayout`, `cancelPayout`, `returnToDepositor`).

- `DepositForm`: modal on the `LotPurchaseForm` pattern — depositor (datalist of `deposant` parties, remembered identity), `SellerIdFields`, date, end of contract, note, lines (name, `CategorySelect`, sale price, « % » or « Net » choice with its amount, « Net garanti » checkbox when Net).
- `ConsignmentView`: « Nouveau dépôt » button; groups by depositor; per piece: reference, name, price, terms, state label, owed; actions « Reverser » (amount prefilled with `saleOwedCents`, payment method), « Annuler le reversement », « Rendre »; filter « En cours / Tout »; depositor total owed; expired contracts highlighted.
- If the page is opened with the setting off, it says the function is off and links to Réglages.

- [ ] **Step 1:** Implement; `npm run typecheck` and `npm run lint` PASS.
- [ ] **Step 2:** Browser check (`npm run dev`): turn the setting on, the tab appears above Réglages; record a 2-piece deposit; sell one below its net; payout; return the other; CA and receipts book show only the commission; turn the setting off, tab gone.
- [ ] **Step 3:** Commit `feat: consignment tab and deposit window`.

### Task 6: Deposit slip, depositor statement, notes

**Files:**
- Create: `src/lib/depositDocs.ts`, `src/lib/depositDocs.test.ts`, print components next to the existing receipt printing (`ConsignmentView` buttons « Bon de dépôt » and « Relevé »).
- Modify: `CHANGELOG.md`.

**Interfaces:**
- `depositSlip(depositId, products, party, settings): { title: string; lines: {reference, name, salePrice, terms}[]; endDate?: string; termsText: string }` — `termsText` states, per kind of terms present, who bears a lower price (shared / guaranteed), in the wording of the spec.
- `depositorStatement(partyId, products, movements, now): { sold: {name, date, priceCents, commissionCents, owedCents, paidAt?}[]; inStock: {name, salePrice}[]; owedCents: number; paidCents: number }`

- [ ] **Step 1: Failing tests** for both builders (one shared and one guaranteed piece; one sold and paid, one in stock).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement and wire printing (same print approach as the sale receipt; signature boxes « Le déposant » / « La boutique » on the slip). **Step 4:** PASS.
- [ ] **Step 5:** CHANGELOG paragraph; `npm run check` PASS.
- [ ] **Step 6:** Commit `feat: deposit slip and depositor statement`.
