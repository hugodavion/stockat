# TVA par article Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let each article carry its own VAT rate and scheme (margin scheme or normal VAT), frozen on every sale line, with correct mixed sale slips, margins and VAT figures.

**Architecture:** Two optional, non-indexed fields on `Product` (`vatRate`, `vatScheme`), one on `Movement` (`vatScheme`) and one on `Sale` (`deliveryVatRate`). All rules live in `src/lib/vat.ts` (what a sale line freezes, how a line is read), `src/lib/receipt.ts` (slip totals), `src/lib/margin.ts` (HT cost of a normal-VAT line). Components only call these.

**Tech Stack:** TypeScript, React (Next.js static export), Dexie, Vitest + fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-04-tva-par-article-design.md`

## Global Constraints

- No new `this.version(n)` in `db.ts`: all new fields are optional and not indexed.
- A line without `vatScheme` (any sale made before this change) must give exactly today's slip, margin and CA figures.
- No VAT amount ever shown for a line read as `"marge"`.
- Old backups (v2 to v5 and current) restore unchanged; new fields validated: `vatRate` number ≥ 0, `vatScheme` `"marge"` or `"normale"`, `deliveryVatRate` number ≥ 0.
- Consigned lines (`product.consignment`) always take the shop rate and the shop scheme.
- Delivery: shop rate, frozen on the sale as `deliveryVatRate`.
- Rate choices offered: `20`, `10`, `5.5`, `2.1`, `0`.
- User-facing text in French; code, comments, commits in English.
- `npm run check` passes before the work is called done.

## Review Focus

- Shop switches from margin scheme to normal (or back) after sales: old lines without `vatScheme` follow the current setting, new lines keep their frozen scheme — slips must not mix the two readings within one sale.
- Shop in franchise (`vatExempt`) with articles that still carry `vatScheme: "normale"` from before: everything reads as franchise, no VAT anywhere.
- Shop with prices typed HT (`pricesAreTtc: 0`) and an article at 10 %: the TTC on labels, in the sale form and on the slip uses 10 %, not the shop rate.
- A sale converted from a reservation: the line freezes the article's rate at conversion time.
- An article later edited from 20 % to 10 %: past sale lines and their slips keep 20 %.

---

### Task 1: VAT rules in `vat.ts` and the new types

**Files:**
- Modify: `src/lib/types.ts` (`Product`, `Movement`, `Sale`)
- Modify: `src/lib/vat.ts`
- Test: `src/lib/vat.test.ts`

**Interfaces:**
- Produces:
  - `type VatScheme = "marge" | "normale"` (types.ts); `Product.vatRate?: number`, `Product.vatScheme?: VatScheme`, `Movement.vatScheme?: VatScheme`, `Sale.deliveryVatRate?: number`.
  - `VAT_RATE_CHOICES: number[]` = `[20, 10, 5.5, 2.1, 0]`.
  - `lineScheme(move: Pick<Movement, "vatScheme">, settings?: Pick<Settings, "vatExempt" | "vatMarginScheme"> | null): "marge" | "normale" | "franchise"` — `vatExempt` → `"franchise"`; else `move.vatScheme` if set; else `vatMarginScheme ? "marge" : "normale"`.
  - `saleVat(product: Pick<Product, "vatRate" | "vatScheme" | "consignment">, settings?: Settings | null): { vatRate: number; vatScheme: VatScheme }` — what a new sale line freezes. Shop rate = `vatRateOf(settings)`, shop scheme = `vatMarginScheme && !vatExempt ? "marge" : "normale"`. Consigned or `vatExempt` → shop rate + shop scheme. `vatScheme: "normale"` with a finite `vatRate` → that rate, `"normale"`. `vatScheme: "marge"` → shop rate, `"marge"` only if the shop is under the margin scheme, else shop scheme. Otherwise shop rate + shop scheme.
  - `productPriceSettings(product, settings): Settings` — `withSettings({ ...settings, vatRate: saleVat(product, settings).vatRate })`, for labels and the sale form.
  - `vatChoiceOf(product): string` → `"boutique" | "marge" | "<rate>"` (e.g. `"5.5"`); `vatFieldsOf(choice: string): Pick<Product, "vatRate" | "vatScheme">` (`"boutique"` → both undefined, `"marge"` → `{ vatScheme: "marge" }`, a rate → `{ vatScheme: "normale", vatRate }`).
  - `vatChoiceLabel(product): string` → `"Boutique"`, `"Marge"` or `"20 %"` / `"5,5 %"` (French decimal comma).
  - `parseVatChoice(text: string): Pick<Product, "vatRate" | "vatScheme"> | undefined` — accepts the labels above, case- and space-insensitive, `"5.5"` or `"5,5 %"`; unknown text → `undefined`.

- [ ] **Step 1: Write the failing tests** in `vat.test.ts`:
  - `lineScheme`: `{}` + `{vatMarginScheme:true}` → `"marge"`; `{}` + `{}` → `"normale"`; `{vatScheme:"normale"}` + `{vatMarginScheme:true}` → `"normale"`; `{vatScheme:"normale"}` + `{vatExempt:true}` → `"franchise"`.
  - `saleVat`: margin shop at 20 + `{vatScheme:"normale", vatRate:10}` → `{vatRate:10, vatScheme:"normale"}`; same product with `consignment` set → `{20, "marge"}`; `{}` in margin shop → `{20,"marge"}`; `{vatScheme:"marge"}` in normal shop → `{20,"normale"}`; `{vatScheme:"normale", vatRate:10}` in `vatExempt` shop (rate 0) → `{0,"normale"}`.
  - `productPriceSettings` with `pricesAreTtc:0`, product at 10 %: `splitMoney(100, …).ttc === 110`.
  - Round trips: `vatFieldsOf(vatChoiceOf(p))` equals `p`'s fields for boutique / marge / 5.5; `vatChoiceLabel({vatScheme:"normale", vatRate:5.5}) === "5,5 %"`; `parseVatChoice("5,5 %")` → `{vatScheme:"normale", vatRate:5.5}`, `parseVatChoice("marge")` → `{vatScheme:"marge"}`, `parseVatChoice("boutique")` → `{}`, `parseVatChoice("abc")` → `undefined`.
- [ ] **Step 2:** `npx vitest run src/lib/vat.test.ts` — Expected: FAIL (functions not exported).
- [ ] **Step 3:** Add the types and functions above.
- [ ] **Step 4:** `npx vitest run src/lib/vat.test.ts` — Expected: PASS.
- [ ] **Step 5:** Commit `feat: per-article VAT rules and types`.

### Task 2: Freeze rate and scheme on sales; delivery at the shop rate

**Files:**
- Modify: `src/lib/sales.ts` (line building, ~l.150-170; sale doc)
- Modify: `src/lib/movements.ts` (`saveMovement`, sale case)
- Modify: `src/lib/settlement.ts` (`deliveryOf`)
- Test: `src/lib/sales.test.ts`, `src/lib/settlement.test.ts`, `src/lib/movements.test.ts`

**Interfaces:**
- Consumes: `saleVat` (Task 1).
- Produces: every new sale line has `vatRate` + `vatScheme` from `saleVat(product, settings)`; every new `Sale` has `deliveryVatRate = vatRateOf(settings)`. `deliveryOf(sale: Pick<Sale, "deliveryFeeCents" | "status" | "deliveryVatRate">, sample?)` uses `sale.deliveryVatRate` when finite, else `sample.vatRate` as today.

- [ ] **Step 1: Write the failing tests:**
  - `sales.test.ts` "freezes the article's VAT": margin shop at 20 %, article A `{vatScheme:"normale", vatRate:10}`, article B plain; one sale with both → A's line `vatRate 10, vatScheme "normale"`, B's line `20, "marge"`, sale `deliveryVatRate 20`. Then update A to `vatRate: 5.5`: the stored line still says 10.
  - `sales.test.ts` "consigned line ignores the article's rate": consigned article with `vatRate 10, vatScheme "normale"` → line `20`, shop scheme.
  - `sales.test.ts` "reservation conversion freezes at conversion": reserve A while plain, set A to 10 % normal, convert → line `vatRate 10`.
  - `movements.test.ts`: `saveMovement` sale of A → `vatRate 10, vatScheme "normale"`; a purchase (`entree`) keeps the shop snapshot and no `vatScheme`.
  - `settlement.test.ts`: `deliveryOf({deliveryFeeCents:1200, status:"active", deliveryVatRate:20}, {vatRate:10})` → `vat 2` (20 %, not 10); without `deliveryVatRate` → uses 10 as today.
- [ ] **Step 2:** run the three files — Expected: FAIL.
- [ ] **Step 3:** In `sales.ts` set `const vat = saleVat(product, settings)` per line and spread `vatRate`/`vatScheme`; add `deliveryVatRate: vatRateOf(settings)` to the sale. In `saveMovement`, for `isSale` only, override the snapshot's `vatRate` and add `vatScheme`. In `deliveryOf`, prefer `sale.deliveryVatRate`.
- [ ] **Step 4:** run — Expected: PASS; then `npm test` — Expected: all green.
- [ ] **Step 5:** Commit `feat: freeze the article's VAT rate and scheme on each sale line`.

### Task 3: Mixed slip totals and mentions

**Files:**
- Modify: `src/lib/receipt.ts` (`receiptNotes`, new `receiptTotals`)
- Modify: `src/components/ReceiptPrint.tsx` (totals block, line tag)
- Test: `src/lib/receipt.test.ts`

**Interfaces:**
- Consumes: `lineScheme` (Task 1), `deliveryOf` (Task 2).
- Produces:
  - `receiptNotes(settings, lines)` — `lines` type gains `vatScheme?`. `marginScheme` becomes "not exempt and at least one line reads `"marge"`"; franchise rule unchanged (setting or all lines at 0 %). `hideVat` true when franchise or every line reads `"marge"`.
  - `receiptTotals(settings, lines: Movement[], delivery: { ht: number; vat: number; ttc: number; rate: number }): { ttc: number; ht: number | null; byRate: { rate: number; vat: number }[]; mixed: boolean; hideVat: boolean }` — `byRate` sums VAT of lines reading `"normale"` (via `splitMovementMoney`) plus the delivery at `delivery.rate`, sorted by rate descending, rounded to cents; `mixed` = some `"marge"` and some `"normale"` line; `ht` = null when mixed or hideVat, else total HT; `ttc` = all lines + delivery.
- [ ] **Step 1: Write the failing tests** (`receipt.test.ts`):
  - all-margin lines in a margin shop → `hideVat true`, notes contain `MARGIN_SCHEME_MENTION` (unchanged behaviour).
  - lines without `vatScheme` in a normal shop at 20 % → `byRate [{rate:20, vat:…}]`, `ht` set, `mixed false` (same totals as today).
  - mixed: one `"marge"` line 300 € TTC + one `"normale"` 10 % line 110 € TTC, delivery 12 € at 20 % → `mixed true`, `ht null`, `byRate [{rate:20, vat:2}, {rate:10, vat:10}]`, `ttc 422`, notes contain `MARGIN_SCHEME_MENTION`, `hideVat false`.
  - one `"normale"` line at 0 % next to a 20 % line → no `VAT_EXEMPT_MENTION`.
  - franchise shop with a `"normale"` line → `hideVat true`, `VAT_EXEMPT_MENTION`.
- [ ] **Step 2:** `npx vitest run src/lib/receipt.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implement; in `ReceiptPrint` replace the local `amounts` reduce with `receiptTotals` (delivery rate: `sale.deliveryVatRate ?? move.vatRate ?? 20`): when not `hideVat`, show "Total HT" only if `ht !== null`, one row per `byRate` entry labelled `TVA {rate} %` (mixed: `dont TVA {rate} %`), then "Total TTC". In a mixed slip, a normal line gets `<small>TVA {rate} %</small>` under its name.
- [ ] **Step 4:** run — Expected: PASS.
- [ ] **Step 5:** Commit `feat: mixed sale slips show VAT only on normal-VAT lines`.

### Task 4: Margins and VAT figures (CA, dashboard)

**Files:**
- Modify: `src/lib/margin.ts` (`saleMargins`), its callers (grep `saleMargins(`)
- Modify: `src/lib/vat.ts` (new `collectedVat`)
- Modify: `src/components/CaView.tsx`, `src/components/DashboardView.tsx`
- Test: `src/lib/margin.test.ts`, `src/lib/vat.test.ts`

**Interfaces:**
- Consumes: `lineScheme` (Task 1).
- Produces:
  - `saleMargins(sold: Movement, cost: number, settings?: Pick<Settings, "vatExempt" | "vatMarginScheme"> | null): MarginSet` — when `settings.vatMarginScheme` and `!vatExempt` and the line reads `"normale"`: purchase part = `purchaseUnitCostCents * quantity / 100` when that field is a safe integer, else `cost`; restoration part = `cost − purchase`; `costHt = purchase × 100 / (100 + rate) + restoration`; `ht = parts.ht − costHt`, `vatDueOnMargin = 0`, `vatOnMargin = ht`, `ttc` and `entered` unchanged. Every other case: exactly today's result. All callers pass settings.
  - `collectedVat(move: Movement, settings?): { vat: number; rate: number | null }` — `splitMovementMoney(move).vat` and its rate when the line reads `"normale"`, else `{ vat: 0, rate: null }`. Callers pass `shopSale(move)` / `shopMoney` input as today.
- [ ] **Step 1: Write the failing tests:**
  - `margin.test.ts`: margin shop, normal line at 20 %, sale 240 € TTC, `purchaseUnitCostCents 12000`, restoration 1000, cost 130 → `ht = 200 − (100 + 10) = 90`, `vatDueOnMargin 0`, `vatOnMargin 90`, `ttc 110`.
  - `margin.test.ts`: same line with no settings passed (normal shop) → identical to the current result (`ht = 200 − 130 = 70`).
  - `margin.test.ts`: margin line in a margin shop → unchanged existing expectations.
  - `vat.test.ts`: `collectedVat` of a marge line → `{vat:0, rate:null}`; of a normal 10 % line 110 € TTC → `{vat:10, rate:10}`; old line without scheme in a normal shop → its VAT as today.
- [ ] **Step 2:** run both files — Expected: FAIL.
- [ ] **Step 3:** Implement; in `CaView` the `vat` total and `rates` come from `collectedVat` (goods) plus delivery VAT (`deliveryOf`, rate = `sale.deliveryVatRate ?? sample.vatRate`); `ht`/`ttc` totals unchanged. Dashboard `vat` the same way. Pass `settings` to `saleMargins` everywhere.
- [ ] **Step 4:** `npm test` — Expected: all green.
- [ ] **Step 5:** Commit `feat: margins and collected VAT follow each line's VAT scheme`.

### Task 5: Article form, labels, sale form

**Files:**
- Modify: `src/components/ProductForm.tsx`, `src/components/LabelsPrint.tsx`, `src/components/SaleForm.tsx`
- Modify: `src/lib/importExcel.ts` / product save path only if `ProductForm` save goes through a lib function that drops unknown fields (check; keep the new fields).

**Interfaces:**
- Consumes: `VAT_RATE_CHOICES`, `vatChoiceOf`, `vatFieldsOf`, `productPriceSettings` (Task 1).
- Produces: UI only.
- [ ] **Step 1:** `ProductForm`: a select « TVA à la vente » next to the sale price, hidden when `settings.vatExempt`. Options: « Comme la boutique » (`boutique`), « Régime de la marge » (`marge`, only when `settings.vatMarginScheme`), then « TVA normale 20 % / 10 % / 5,5 % / 2,1 % / 0 % ». Initial value `vatChoiceOf(product)`; saved through `vatFieldsOf` (remove both fields for `boutique`). When the shop is under the margin scheme and the choice is a rate, show under the purchase price: « Saisissez le prix TTC de la facture ; la TVA récupérable est retirée pour la marge. »
- [ ] **Step 2:** `LabelsPrint.priceOf` and `SaleForm` (`ttcFactor` per line, settlement `price` per line) use `productPriceSettings(product, settings)` instead of the shop settings; delivery keeps the shop settings.
- [ ] **Step 3:** `npm run typecheck && npm test` — Expected: no errors, all green.
- [ ] **Step 4:** Browser check on `npm run dev` (server « stockat-web »): margin shop, article at 10 %, sell it with a plain article and 12 € delivery; the slip shows the mention, « dont TVA 20 % » 2,00 € and « dont TVA 10 % », and the tag on the 10 % line; CA VAT figure matches.
- [ ] **Step 5:** Commit `feat: choose the VAT rate and scheme on each article`.

### Task 6: Backups, Excel, changelog

**Files:**
- Modify: `src/lib/backup.ts` (product, movement, sale validation)
- Modify: `src/lib/excel.ts` (article sheet: column « TVA » as the last column, so existing columns keep their position), `src/lib/importExcel.ts` (key `"tva"` → `parseVatChoice`)
- Modify: `CHANGELOG.md` (1.5.0 paragraph)
- Test: `src/lib/backup.test.ts`, `src/lib/excel.test.ts` (create), `src/lib/importExcel.test.ts` (create)

**Interfaces:**
- Consumes: `vatChoiceLabel`, `parseVatChoice` (Task 1).
- [ ] **Step 1: Write the failing tests:**
  - `backup.test.ts`: a backup with a product `{vatRate:10, vatScheme:"normale"}`, a sale line `vatScheme:"normale"` and a sale `deliveryVatRate:20` restores them; `vatScheme:"autre"` on a product → restore refused; `vatRate:-1` → refused; an existing old-backup fixture without these fields still restores.
  - `excel.test.ts`: `buildWorkbookXml` with one plain and one 5,5 % article contains the header `TVA` and the cells `Boutique` and `5,5 %`.
  - `importExcel.test.ts`: `parseArticleFile` of a CSV with a `TVA` column (`10 %`, `marge`, empty) → fields `{vatScheme:"normale", vatRate:10}`, `{vatScheme:"marge"}`, none; a file without the column → no VAT fields; `importArticles` stores them.
- [ ] **Step 2:** run the three files — Expected: FAIL.
- [ ] **Step 3:** Implement. Import: an unknown value in the `TVA` column is ignored (field left unset), not an error.
- [ ] **Step 4:** run — Expected: PASS.
- [ ] **Step 5:** `CHANGELOG.md`, 1.5.0, new paragraph « TVA par article » (for the shop owner): choose on each article « comme la boutique », « régime de la marge » or a normal VAT rate; mixed slips show VAT only on normal-VAT lines; purchase price stays TTC and the recoverable VAT is removed for the margin; the CA's VAT figure now counts only VAT actually collected (normal-VAT lines and delivery).
- [ ] **Step 6:** `npm run check` — Expected: exit 0.
- [ ] **Step 7:** Commit `feat: per-article VAT in backups and Excel; changelog`.
