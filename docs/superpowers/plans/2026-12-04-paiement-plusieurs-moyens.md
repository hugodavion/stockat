# Paiement avec plusieurs moyens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one sale be paid with several methods the same day (e.g. cash + card), optional, without changing single-method sales.

**Architecture:** Optional non-indexed `Sale.payments`. All rules in `src/lib/payments.ts`; `saveSale` resolves the parts (the last part takes the rest, computed from the frozen lines), the receipts book splits a sale into one line per part, receipt/Excel print the detail, backups validate it.

**Tech Stack:** TypeScript, React, Dexie, Vitest + fake-indexeddb.

**Spec:** `docs/superpowers/specs/2026-12-04-paiement-plusieurs-moyens-design.md`

## Global Constraints

- No new `this.version(n)`; `Sale.payments` is optional and not indexed.
- A sale without `payments` gives exactly today's receipt, receipts-book lines and ids, Excel cells.
- 2 to 10 parts; each method in `especes | carte | virement | cheque | autre`; each amount an integer number of cents > 0.
- Amount split = what the customer pays at the counter: sum of line TTC (full price, consigned lines included) + delivery TTC − deposit, in cents.
- `Sale.paymentMethod` = method of the largest part (first on a tie); `paymentReference` = "".
- French user text; English code and comments.

## Review Focus

- Sale with a consigned piece: the receipts book records the shop's part only; split lines must add up exactly to that amount.
- Sale converted from a reservation with a deposit: the split covers the balance only.
- A void of a split sale: one negative line per part, same methods, sum = −(sale amount).
- Prices typed HT and an article at its own VAT rate: the due amount uses the frozen line TTC.
- Restoring a backup holding a split sale into this version; an old backup without `payments`.

---

### Task 1: `payments.ts` rules and type

**Files:** Create `src/lib/payments.ts`, `src/lib/payments.test.ts`; Modify `src/lib/types.ts` (`Sale`).

**Interfaces — Produces:**
- `type SalePayment = { method: PaymentMethod; amountCents: number; reference?: string }`; `Sale.payments?: SalePayment[]`.
- `type PaymentPartInput = { method: PaymentMethod; amountCents?: number; reference?: string }`.
- `resolvePayments(parts: PaymentPartInput[], dueCents: number): SalePayment[]` — the last part's amount = `dueCents − sum(others)`; errors (French): `dueCents <= 0` → « Il n'y a rien à encaisser : un seul moyen suffit. »; fewer than 2 or more than 10 parts → « Indiquez de 2 à 10 moyens de paiement. »; method missing / `non_renseigne` / unknown → « Choisissez le moyen de chaque paiement. »; a non-last amount not a safe integer > 0 → « Chaque montant doit être supérieur à zéro. »; rest ≤ 0 → « Les montants dépassent le total à encaisser. ». References trimmed, max 200 chars, dropped when empty.
- `mainMethod(payments: SalePayment[]): PaymentMethod` — largest amount, first on tie.
- `paymentsText(payments: SalePayment[], separator = " · "): string` — `Espèces 200,00 € · Carte bancaire 300,00 €`, reference in parentheses after the amount when present (labels from `PAYMENT_LABEL`, amounts with `money`).
- `bookShares(amountCents: number, payments: SalePayment[]): number[]` — split `amountCents` in proportion to the parts, rounded, last share takes the remainder (sum exact; equal to the parts when `amountCents` = their sum).
- `validStoredPayments(value: unknown): boolean` — undefined → true; else array of 2–10 objects with a valid method (not `non_renseigne`), safe-integer amount > 0, optional string reference ≤ 200.

- [ ] Step 1: tests — `resolvePayments([{method:"especes", amountCents:20000},{method:"carte"}], 50000)` → `[{especes,20000},{carte,30000}]`; each error message above; reference `" 123 "` → `"123"`, `""` dropped. `mainMethod` tie → first. `paymentsText` exact string with `money(200)` / `money(300)` and a cheque reference. `bookShares(4500, [20000, 30000 parts])` → `[1800, 2700]`; `bookShares(333, three equal parts)` sums to 333. `validStoredPayments` true for undefined and a valid list, false for 1 part, amount 0, method `non_renseigne`, 11 parts.
- [ ] Step 2: run `npx vitest run src/lib/payments.test.ts` — Expected: FAIL.
- [ ] Step 3: implement.
- [ ] Step 4: run — Expected: PASS. Commit `feat: rules for paying a sale with several methods`.

### Task 2: `saveSale` stores the split

**Files:** Modify `src/lib/sales.ts`; Test `src/lib/sales.test.ts`.

**Interfaces:** Consumes `resolvePayments`, `mainMethod`. `SaveSaleInput.payments?: PaymentPartInput[]` (absent or empty = single method as today).

- [ ] Step 1: tests — sale 300 + 200 € (TTC shop), delivery 12 €, parts `[{especes, 20000},{carte}]` → stored `payments [{especes,20000},{carte,31200}]`, `paymentMethod "carte"`, `paymentReference ""`; with a reservation deposit of 50 € the last part is 26200; parts summing over the due → rejects « dépassent » and nothing is saved (no sale, no movement); no `payments` input → sale has no `payments` (unchanged).
- [ ] Step 2: run — Expected: FAIL.
- [ ] Step 3: in the transaction, sum `paidTtcCents(movement)` of the built lines; after the loop, if `input.payments?.length`, `due = goods + round(deliveryOf(sale).ttc*100) − sale.depositCents`, `payments = resolvePayments(...)`, `db.sales.update(saleId, { payments, paymentMethod: mainMethod(payments), paymentReference: "" })`.
- [ ] Step 4: `npm test` — Expected: green. Commit `feat: save a sale paid with several methods`.

### Task 3: receipts book, receipt, Excel, backups

**Files:** Modify `src/lib/receiptsBook.ts`, `src/components/ReceiptPrint.tsx`, `src/lib/excel.ts`, `src/lib/backup.ts`; Tests `receiptsBook.test.ts`, `excel.test.ts`, `backup.test.ts`.

- [ ] Step 1: tests —
  - receipts book: split sale (parts 20000 especes / 30000 carte, amount 50000) → two `vente` lines ids `vente:<id>:1`, `vente:<id>:2`, payments especes/carte, amounts 20000/30000, labels ending « (1/2) » « (2/2) »; voided → two `annulation` lines −20000/−30000; a sale with a consigned piece (book amount = commission) → shares sum to the commission; a sale without `payments` → exactly one line `vente:<id>` (unchanged).
  - Excel: Ventes sheet cell for a split sale contains `paymentsText(payments, " + ")`.
  - backup: split sale restores with its `payments`; `payments` with one part → refused « vente ».
- [ ] Step 2: run — Expected: FAIL.
- [ ] Step 3: implement; `cut` takes a max length so label + suffix ≤ 80. Receipt: `Paiement : {sale.payments ? paymentsText(sale.payments) : paymentLabel(sale.paymentMethod)}`. Excel journal and Ventes columns: `paymentsText(…, " + ")` when split.
- [ ] Step 4: `npm test` — green. Commit `feat: several payment methods on the receipt, receipts book, Excel and backups`.

### Task 4: Sale form option, changelog

**Files:** Modify `src/components/SaleForm.tsx`, `CHANGELOG.md`.

- [ ] Step 1: under « Paiement », a text button « Payer avec plusieurs moyens » shown when `settlement.balanceCents > 0` and not split. Split mode replaces the single select: rows (method select without « Non renseigné », amount input, reference input for chèque/virement), last row amount read-only = due − others (shown, « reste »), « Ajouter un moyen » (max 10), « Retirer » on rows beyond 2, « Un seul moyen » to go back. Starts with 2 rows: especes (empty amount) and carte. Submit sends `payments` (amounts of all but the last) only in split mode; a rest ≤ 0 shows the error and blocks.
- [ ] Step 2: `npm run typecheck && npm test` — green.
- [ ] Step 3: browser: sale 500 € → split 200 espèces + rest carte → receipt shows both, receipts book two lines and totals per method; single-method sale unchanged.
- [ ] Step 4: CHANGELOG 1.5.0 paragraph « Paiement avec plusieurs moyens ». `npm run check` → exit 0. Commit `feat: optional several payment methods in the sale form`.
