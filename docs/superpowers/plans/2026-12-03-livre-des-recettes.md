# Ventes inaltérables et livre des recettes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A receipts book built automatically from sales, voids and deposits, with optional (off by default) automatic chained closures of days older than 7 days, and a fingerprinted CSV archive on disk.

**Architecture:** The book lines are computed on the fly (pure `src/lib/receiptsBook.ts`). Day closures are frozen records in a new Dexie table `closures` (DB v7), chained by SHA-256 and created at startup and after each automatic backup. Saving a sale dated in a closed day records it today instead. The CSV + fingerprint chain of the purchase register is generalised and reused for the book.

**Tech Stack:** TypeScript, React 19, Next.js static export, Dexie, Vitest (jsdom + fake-indexeddb), Electron (CommonJS).

**Spec:** `docs/superpowers/specs/2026-12-03-livre-des-recettes-design.md`

## Global Constraints

- Never lose a shop's data: schema change = new `this.version(7)` in `src/lib/db.ts`, never edit v1–v6; migration test in `src/lib/migrations.test.ts`.
- No existing sale, movement or reservation is modified by the migration or by a closure.
- Old JSON backups (formats 2 to 5) stay restorable; new backups are format 6 with optional `closures`.
- Logic in `src/lib/` with tests; UI text in French; code, identifiers, comments, commit messages in English.
- A day = local date of the computer, `AAAA-MM-JJ`.
- Closures are optional: setting `Settings.closeDays` (« Figer les journées de plus de 7 jours »), **false by default**. Off → no closure created, no date moved, no deposit edit refused, no « clôturées jusqu'au » line. The book, its tab and its archive work in both cases. Turning it off keeps the existing closures.
- Closing delay: a day is closed when it is **more than 7 days old**: on 2026-12-11, day 2026-12-03 is closed, 2026-12-04 is not (`CLOSING_DELAY_DAYS = 7`).
- Exact message: « Cette journée est clôturée (plus de 7 jours). La vente est enregistrée à la date d'aujourd'hui. »
- Exact note line: « Journées clôturées jusqu'au JJ/MM/AAAA. Les totaux de ces journées ne peuvent plus changer. »
- Never block a sale at the counter; never ask the shop for a daily action.
- Stockat never deletes archive files.
- Run `npm run check` before calling the work done. Feature → version 1.5.0, CHANGELOG entry in French for the end user.

## Review Focus

0. **Shop that never turns the setting on** — nothing may change for it except the new tab and archive: old-dated sales keep their date. (Task 5 test `garde la date quand la cloture est desactivee`.)
1. **A sale linked to a reservation with a deposit** — the book must show the deposit on the reservation day and only the balance on the sale day; total over both days = sale total. (Task 2 test `compte l'acompte le jour de la reservation et le solde le jour de la vente`.)
2. **A sale corrected through the movement form (`editingId`)** — the old line gets an « Annulation » line on the correction day and the new one a « Vente » line; nothing disappears. (Task 2 test `une correction donne une annulation et une nouvelle vente`.)
3. **Editing a reservation whose deposit day is closed** — changing the deposit amount or method would rewrite a closed day: refuse with a clear message; other edits (échéance, note) still allowed. (Task 5 test.)
4. **Days with no sale between two closed days, or a computer whose clock went back** — the guard uses `max(limit from today, last closure day)`, so a late sale can never land behind an existing closure and break the chain order. (Task 3 test `ne cloture jamais avant la derniere cloture`, Task 5 test.)
5. **Restoring an old backup (format 5, no closures) after closures exist** — closures are cleared with the rest and rebuilt at next startup; the import must not fail. (Task 6 test.)

---

### Task 1: Generic chained CSV

**Files:**
- Create: `src/lib/chainedCsv.ts`, `src/lib/chainedCsv.test.ts`
- Modify: `src/lib/registerArchive.ts` (use the generic code; keep its exports and behaviour)

**Interfaces:**
- Produces:
  - `csvCell(value: string | number): string` (current `cell`, Excel-formula neutralisation included)
  - `csvMoney(value: number): string` (`120` → `"120,00"`)
  - `csvDay(iso: string): string` (`JJ/MM/AAAA`, local)
  - `sha256Hex(text: string): Promise<string>`
  - `chainedCsv(header: string[], rows: string[][], chainStart: string): Promise<string>` — rows are raw values, cells escaped inside; BOM + `\r\n`; last column `Empreinte` added to the header by the function.
  - `checkChainedCsv(text: string, chainStart: string): Promise<number | null>`

- [ ] **Step 1: Write failing tests** in `chainedCsv.test.ts` (`// @vitest-environment node`): `chainedCsv(["A","B"], [["1","x;y"]], "TEST")` has header `A;B;Empreinte` and line starting `1;"x;y";`; `checkChainedCsv` returns `null` on it, `1` after replacing `x;y` by `x;z`, and `1` when checked with chain start `"AUTRE"`.
- [ ] **Step 2: Run** `npx vitest run src/lib/chainedCsv.test.ts` — FAIL (module missing).
- [ ] **Step 3: Implement** `chainedCsv.ts` by moving the helpers out of `registerArchive.ts`; `registerCsv`/`checkRegisterCsv` become thin wrappers with chain start `"STOCKAT-REGISTRE-DES-ACHATS"` and the same header minus `Empreinte`.
- [ ] **Step 4: Run** `npx vitest run src/lib/chainedCsv.test.ts src/lib/registerArchive.test.ts` — PASS (register tests unchanged: same output byte for byte).
- [ ] **Step 5: Commit** `refactor: extract chained CSV helpers from the register archive`

### Task 2: Receipts book lines

**Files:**
- Create: `src/lib/receiptsBook.ts`, `src/lib/receiptsBook.test.ts`

**Interfaces:**
- Consumes: `splitMovementMoney` (`src/lib/vat.ts`), `deliveryOf` (`src/lib/settlement.ts`), types `Sale`, `Movement`, `Reservation`, `Product`, `PaymentMethod`.
- Produces:
  ```ts
  export type BookLineKind = "vente" | "acompte" | "annulation";
  export type BookLine = {
    id: string;            // "vente:<saleId|movementId>", "acompte:<reservationId>", "annulation:<saleId|movementId>"
    kind: BookLineKind;
    date: string;          // ISO
    day: string;           // AAAA-MM-JJ, local
    receiptNumber: string; // "" for a deposit
    customer: string;
    label: string;
    amountCents: number;   // negative for "annulation"
    payment: PaymentMethod;
  };
  export function localDay(iso: string): string;
  export function buildReceiptsBook(data: { sales: Sale[]; movements: Movement[]; reservations: Reservation[]; products: Product[] }): BookLine[];
  export function bookTotals(lines: BookLine[]): { count: number; totalCents: number; byPayment: Partial<Record<PaymentMethod, number>> };
  ```

Rules (from the spec):
- Sale (`Sale` record): amount = Σ `splitMovementMoney(line).ttc` of its movements (voided ones included: the money was received) + delivery TTC computed with `deliveryOf({ ...sale, status: "active" }, firstLine)` − `depositCents`, in cents; payment = `sale.paymentMethod`; label `Vente – ` + product names joined by `, ` (cut to 80 characters).
- Simple sale (movement `type "sortie"`, `reason "vente"`, no `saleId`): one-line sale, payment `"non_renseigne"`, receipt number of the movement.
- Void: for a voided sale (`voidedAt`) or voided simple-sale movement, an extra `annulation` line dated `voidedAt`, label `Annulation du bon <n°>`, amount = −(sale line amount), same payment.
- Deposit: each reservation with `depositCents > 0` (any status), dated `createdAt`, label `Acompte réservation – <product name>`, payment `depositPaymentMethod`, customer = "" (name not needed).
- Sort: by `date`, then `acompte` < `vente` < `annulation`, then `id`.

- [ ] **Step 1: Write failing tests**, each building plain objects:
  - `compte une vente avec livraison au jour de la vente`: one sale 2 lines 100 € + 50 € TTC, delivery 2000 cents, `especes` → one line `{kind:"vente", amountCents:17000, payment:"especes", day:"2026-03-05"}`.
  - `compte l'acompte le jour de la reservation et le solde le jour de la vente`: reservation created 2026-03-01 deposit 5000 `carte`, sale 2026-03-05 total 20000 with `depositCents:5000` → lines `[acompte 5000 carte 2026-03-01, vente 15000 2026-03-05]`.
  - `garde la vente annulee et ajoute une annulation le jour de l'annulation`: sale 2026-03-05 voided 2026-03-20 → `[vente +X 2026-03-05, annulation −X 2026-03-20]`.
  - `une correction donne une annulation et une nouvelle vente`: movement A (simple sale, voidedAt 2026-03-06) and movement B (`reversalOfId: A.id`, date 2026-03-06) → vente A, annulation A, vente B; B's payment `"non_renseigne"`.
  - `garde l'acompte d'une reservation annulee`: cancelled reservation with deposit → one `acompte` line.
  - `ignore les achats et les sorties qui ne sont pas des ventes`.
  - `bookTotals` sums count, total and per payment.
- [ ] **Step 2: Run** `npx vitest run src/lib/receiptsBook.test.ts` — FAIL.
- [ ] **Step 3: Implement** `receiptsBook.ts` (a short comment per function; explain why voided lines still count).
- [ ] **Step 4: Run** the same command — PASS.
- [ ] **Step 5: Commit** `feat: build the receipts book from sales, voids and deposits`

### Task 3: Day closures (pure)

**Files:**
- Modify: `src/lib/types.ts` (add `DayClosure`)
- Create: `src/lib/closures.ts`, `src/lib/closures.test.ts`

**Interfaces:**
- Consumes: `BookLine`, `bookTotals`, `localDay` (Task 2); `sha256Hex` (Task 1).
- Produces:
  ```ts
  // types.ts
  export type DayClosure = {
    id: string; day: string; count: number; totalCents: number;
    byPayment: Partial<Record<PaymentMethod, number>>;
    cumulativeCents: number; firstLine: string; lastLine: string;
    hash: string; previousHash: string; createdAt: string;
  };
  // closures.ts
  export const CLOSING_DELAY_DAYS = 7;
  export const CLOSED_DAY_MESSAGE = "Cette journée est clôturée (plus de 7 jours). La vente est enregistrée à la date d'aujourd'hui.";
  export function closableThrough(now: Date): string;               // last day that may be closed: today − 8 days
  export function closedThrough(closures: DayClosure[], now: Date): string; // max(closableThrough(now), last closure day)
  export function isDayClosed(day: string, closures: DayClosure[], now: Date): boolean; // day <= closedThrough
  export function closeDays(lines: BookLine[], closures: DayClosure[], now: Date): Promise<DayClosure[]>; // new closures only
  export function checkClosures(closures: DayClosure[]): Promise<string | null>; // first broken day, else null
  ```
- `closeDays`: groups lines by `day`, keeps days `> last closure day` and `<= closableThrough(now)`, in ascending order; `cumulativeCents` continues from the last closure; chain start `"STOCKAT-LIVRE-DES-RECETTES"`; `hash = sha256Hex(previousHash + "\n" + content)` where content is `day;count;totalCents;<byPayment as JSON with sorted keys>;cumulativeCents;firstLine;lastLine`. Days with no line get no record.

- [ ] **Step 1: Write failing tests**:
  - `cloture les journees de plus de 7 jours seulement`: lines on 2026-12-03 and 2026-12-04, `now` = 2026-12-11T10:00 local → one closure `2026-12-03`.
  - `chaine les clotures et cumule les totaux`: two days → second `previousHash` = first `hash`, `cumulativeCents` = sum.
  - `ne cloture jamais avant la derniere cloture`: existing closure 2026-11-20, line dated 2026-11-18 → no new closure; `isDayClosed("2026-11-18", …)` true.
  - `reste ferme meme si l'horloge recule`: closure 2026-11-20, `now` 2026-11-10 → `isDayClosed("2026-11-15", …)` true.
  - `repere une cloture modifiee`: change `totalCents` of the first of three → `checkClosures` returns its day; untouched → `null`.
  - `ne refait pas une journee deja cloturee`: running `closeDays` twice with the first result fed back → second call returns `[]`.
- [ ] **Step 2: Run** `npx vitest run src/lib/closures.test.ts` — FAIL.
- [ ] **Step 3: Implement** `closures.ts` (comment why the guard uses the last closure too: clock moved back, days without sales).
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: chained day closures after 7 days`

### Task 4: DB v7 and closing at startup

**Files:**
- Modify: `src/lib/db.ts` (table `closures`, `this.version(7)`), `src/lib/migrations.test.ts`
- Create: `src/lib/closuresStore.ts`, `src/lib/closuresStore.test.ts`
- Modify: `src/components/InventoryProvider.tsx` (after `expireReservations()`), `src/components/DesktopBackup.tsx` (in `persist`, before the archives)

**Interfaces:**
- Consumes: `buildReceiptsBook` (Task 2), `closeDays`, `closedThrough`, `isDayClosed`, `CLOSED_DAY_MESSAGE` (Task 3).
- Produces:
  - `db.closures: Table<DayClosure, string>`; v7 `.stores({ closures: "id, day" })`, no upgrade function.
  - `Settings.closeDays?: boolean` in `src/lib/types.ts`; `withSettings` (`src/lib/settings.ts`) normalises it to `false`.
  - `closingEnabled(): Promise<boolean>` — reads `settings.closeDays === true`.
  - `closePastDays(now = new Date()): Promise<number>` — returns 0 without writing when `closingEnabled()` is false; otherwise reads sales, movements, reservations, products, closures; adds the new closures in one `rw` transaction on `db.closures`; returns how many were added. Errors are caught by the callers and logged (`console.error`), never shown as blocking.
  - `closedDayNotice(isoDate: string, now = new Date()): Promise<string>` — `CLOSED_DAY_MESSAGE` if closing is enabled and the day of `isoDate` is closed, else `""`.
- Settings UI: a checkbox « Figer les journées de plus de 7 jours » in `src/components/SettingsView.tsx`, next to the VAT options, help text: « Les ventes de plus de 7 jours ne peuvent plus être modifiées ni ajoutées à leur date : une vente saisie en retard est comptée aujourd'hui. Utile pour un livre des recettes fiable. Si vous désactivez, les journées déjà figées le restent. »

- [ ] **Step 1: Write the failing migration test** `ajoute la table des clotures a une base 1.4 (v6) sans rien perdre`, following the existing v5→v6 test: open a v6 database with one sale, its movement and a purchase; open with the app's `db`; expect the same records and `db.closures.count()` = 0.
- [ ] **Step 2: Write failing store tests**: setting off (default) → `closePastDays` returns 0 and `closedDayNotice` returns `""` for any date; with `closeDays: true` and a sale dated 10 days before `now` and one dated yesterday, `closePastDays(now)` returns 1 and a second call returns 0; `closedDayNotice` returns the message for the old date and `""` for yesterday.
- [ ] **Step 3: Run** `npx vitest run src/lib/migrations.test.ts src/lib/closuresStore.test.ts` — FAIL.
- [ ] **Step 4: Implement** v7, the setting (type, `withSettings`, checkbox) and `closuresStore.ts`; call `closePastDays()` in `InventoryProvider` load and in `DesktopBackup` `persist` (wrapped so a failure never stops loading or the backup).
- [ ] **Step 5: Run** the same tests plus `npx vitest run src/lib/db.test.ts` — PASS.
- [ ] **Step 6: Commit** `feat: closures table (DB v7), closed automatically at startup and after backups`

### Task 5: Closed-day guard on sales and deposits

**Files:**
- Modify: `src/lib/sales.ts` (`saveSale`), `src/lib/movements.ts` (`saveMovement`, sales only), `src/lib/reservations.ts` (`saveReservation`)
- Modify tests: `src/lib/sales.test.ts`, `src/lib/movements.test.ts`, `src/lib/reservations.test.ts`
- Modify: `src/components/SaleForm.tsx`, `src/components/MovementForm.tsx` (show the notice)

**Interfaces:**
- Consumes: `isDayClosed`, `localDay`, `db.closures`, `closedDayNotice`, `CLOSED_DAY_MESSAGE`.
- Produces: no new exports. Inside each transaction (add `db.closures` to its table list; `settings` is already read there), when `settings.closeDays === true` and the sale's day is closed, the sale is saved with `date = nowIso()` (and the receipt number computed from that date). `saveReservation`, when editing a reservation whose `createdAt` day is closed and whose `depositCents` or `depositPaymentMethod` changes, throws `Error("L'acompte de cette réservation date d'une journée clôturée : il ne peut plus être modifié.")`.

- [ ] **Step 1: Write failing tests**:
  - sales: `enregistre aujourd'hui une vente datee d'une journee cloturee` — add a closure for a day 20 days ago, save a sale dated that day → saved `sale.date` is today (same local day as `new Date()`), movement dates match.
  - sales: `garde la date d'une vente des 7 derniers jours` — sale dated 3 days ago keeps its date.
  - sales: `garde la date quand la cloture est desactivee` — same closure as above but `closeDays` false → the 20-day-old date is kept.
  - (the closed-day tests above set `closeDays: true` with `saveSettings`.)
  - movements: same pair for a simple sale through `saveMovement`; a purchase (`entree`/`achat`) dated 20 days ago keeps its date.
  - reservations: changing the deposit of a reservation whose `createdAt` is in a closed day throws the message; changing only `expiresAt` succeeds.
- [ ] **Step 2: Run** `npx vitest run src/lib/sales.test.ts src/lib/movements.test.ts src/lib/reservations.test.ts` — FAIL on the new tests.
- [ ] **Step 3: Implement** the guard (comment: the counter is never blocked, the sale moves to today).
- [ ] **Step 4: Forms**: before calling the save, `SaleForm` and `MovementForm` (sale reason only) get `await closedDayNotice(date)`; after a successful save, show it with the form's existing success/toast mechanism if non-empty.
- [ ] **Step 5: Run** the tests — PASS. Run `npm run typecheck`.
- [ ] **Step 6: Commit** `feat: sales dated in a closed day are recorded today`

### Task 6: Backups format 6

**Files:**
- Modify: `src/lib/backup.ts` (`BackupFile.version` adds `6`, `closures?: DayClosure[]`, export, validation, import, `resetAll`), `electron/main.cjs` (`validateBackupJson` accepts 6), `src/lib/backup.test.ts`

**Interfaces:**
- Consumes: `db.closures`, `DayClosure`.
- Produces: `exportBackup` writes `version: 6` with `closures`. `importBackup` accepts versions 1–6; validates each closure (`id` = `day` matching `/^\d{4}-\d{2}-\d{2}$/`, integer `count`/`totalCents`/`cumulativeCents`, 64-hex `hash` and `previousHash` or chain start) and rejects duplicates with « Une clôture de la sauvegarde est invalide. »; clears and refills `closures` in the same transaction; `resetAll` clears `closures`.

- [ ] **Step 1: Write failing tests**: export → import round trip keeps closures; a format 5 file (no closures) imports after closures existed and leaves `closures` empty; a closure with `count: "x"` is rejected with the message; `resetAll` empties closures.
- [ ] **Step 2: Run** `npx vitest run src/lib/backup.test.ts` — FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat: backups keep the day closures (format 6)`

### Task 7: Receipts archive on disk

**Files:**
- Create: `src/lib/receiptsArchive.ts`, `src/lib/receiptsArchive.test.ts`, `src/lib/receiptsArchiveStore.ts`
- Modify: `electron/registerArchiveFiles.cjs` (+ its test), `electron/main.cjs` (IPC `receipts:archive`), `electron/preload.cjs`, `src/lib/desktop.ts`, `src/components/DesktopBackup.tsx`, `src/components/SettingsView.tsx` (`safetyBackup`)

**Interfaces:**
- Consumes: `chainedCsv`, `csvDay`, `csvMoney` (Task 1); `BookLine`, `buildReceiptsBook` (Task 2); `DayClosure`.
- Produces:
  - `receiptsBookCsv(lines: BookLine[]): Promise<string>` — columns `Date;N° de bon;Client;Libellé;Montant (€);Règlement;Empreinte`, chain start `"STOCKAT-LIVRE-DES-RECETTES"`; `checkReceiptsBookCsv(text)`.
  - `closuresCsv(closures: DayClosure[]): string` — columns `Journée;Ventes;Total (€);Espèces;Carte;Virement;Chèque;Autre;Non renseigné;Cumul (€);Empreinte` (the stored `hash`, no new chain).
  - `archiveReceipts(reason: "courant" | "avant-effacement" | "avant-restauration"): Promise<void>` — same pattern as `archiveRegister` (desktop only, nothing when the book is empty, skip unchanged `courant`).
  - Electron: `writeArchiveFiles(root, folder, files: {base: string; csv: string}[], reason, now)` generic; `writeRegisterArchive` keeps its signature; new `writeReceiptsArchive(root, bookCsv, closuresCsv, reason, now)` writes in `<root>/recettes/`: `livre-des-recettes.csv`, `livre-des-recettes-AAAA-MM.csv`, `clotures.csv`, and for a non-`courant` reason `livre-des-recettes-<reason>-<stamp>.csv` + `clotures-<reason>-<stamp>.csv`.
  - `window.stockat.archiveReceipts(bookCsv, closuresCsv, reason)` → IPC `receipts:archive` (20 MB max each, `assertTrustedIpc`, also written to `extraDir`, failure of the extra copy ignored).

- [ ] **Step 1: Write failing tests**: `receiptsArchive.test.ts` (node env): CSV has 1 header + one line per book line, negative void as `-170,00`, `checkReceiptsBookCsv` null then `1` after editing a line; `closuresCsv` one row per closure. `electron/registerArchiveFiles.test.ts`: `writeReceiptsArchive` creates the three files in `recettes/`, a dated pair for `avant-restauration`, rejects an unknown reason; existing register tests unchanged.
- [ ] **Step 2: Run** `npx vitest run src/lib/receiptsArchive.test.ts electron/registerArchiveFiles.test.ts` — FAIL.
- [ ] **Step 3: Implement** the lib, the Electron files, IPC, preload, `desktop.ts` type; call `archiveReceipts("courant")` in `DesktopBackup` after `archiveRegister`, and `archiveReceipts(reason)` next to `archiveRegister(reason)` in `SettingsView.safetyBackup`.
- [ ] **Step 4: Run** the tests — PASS; `npm run lint:electron` clean.
- [ ] **Step 5: Commit** `feat: fingerprinted receipts book archive next to the backups`

### Task 8: « Livre des recettes » tab

**Files:**
- Create: `src/components/ReceiptsBookView.tsx`
- Modify: `src/components/CaView.tsx` (tab switch in the header)

**Interfaces:**
- Consumes: `useInventory()` data (sales, movements, reservations, products), `buildReceiptsBook`, `bookTotals`, `db.closures`, `closedThrough`, `checkClosures`, `buildSimpleWorkbook`/`saveExcelFile` (`src/lib/excel`), print pattern of `RegistreView`.

- [ ] **Step 1: CaView**: a `segmented` group « Chiffre d'affaires » / « Livre des recettes » under the title; the existing page content is unchanged in the first tab.
- [ ] **Step 2: ReceiptsBookView**: month select (default current month, plus « Toute l'année » per year), table Date / N° de bon / Client / Libellé / Règlement / Montant, a subtotal row per day, month total and totals per payment method; « Exporter Excel » (`livre-des-recettes-AAAA-MM.xls`) and « Imprimer » like the register; the note line « Journées clôturées jusqu'au JJ/MM/AAAA. Les totaux de ces journées ne peuvent plus changer. » (shown only when the setting is on and a closure exists); a warning « Les clôtures ont été modifiées en dehors de Stockat (journée du JJ/MM/AAAA). » when `checkClosures` returns a day. Closures loaded with `db.closures.toArray()` in an effect that sets state in the promise callback (lint rule `react-hooks/set-state-in-effect`).
- [ ] **Step 3: Check in the browser** (`npm run dev`, page `/ca`): setting off → a 20-day-old sale keeps its date and no closure line shows; then turn the setting on in Réglages, seed a sale dated 10 days ago and one today through the forms; reload; the tab shows both lines, the closed-through line shows the old day; a sale entered with a 20-day-old date shows the notice and lands today; print preview fits A4.
- [ ] **Step 4: Commit** `feat: receipts book tab in the revenue page`

### Task 9: Release notes and full check

**Files:**
- Modify: `package.json` (`1.5.0`), `CHANGELOG.md`, `CLAUDE.md` (« schéma versionné (v1 à v7) »)

- [ ] **Step 1:** CHANGELOG 1.5.0 in French for the shop: livre des recettes in Chiffre d'affaires, archive in `sauvegardes/recettes`, and the new optional setting to freeze days after 7 days (off by default).
- [ ] **Step 2: Run** `npm run check` — all green (lint, Electron lint, types, tests, build, audit).
- [ ] **Step 3: Commit** `Stockat 1.5.0: receipts book and frozen days`
