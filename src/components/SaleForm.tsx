"use client";

import { findByCode } from "@/lib/barcode";
import { useMemo, useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { fromDateInput, money, nowIso, parseAmount, parseQty, toDateInput } from "@/lib/format";
import { useClosedDayNotice } from "@/hooks/useClosedDayNotice";
import { splitUnitPrices } from "@/lib/lots";
import { belowNetWarning } from "@/lib/consignment";
import { saveSale, type SaleLineInput } from "@/lib/sales";
import { withSettings } from "@/lib/settings";
import { settlementOf } from "@/lib/settlement";
import type { DeliveryStatus, PaymentMethod, ProductRow, Settings } from "@/lib/types";
import { initialSplitRows, SplitPaymentFields, typedCents, type SplitRow } from "@/components/sale/SplitPaymentFields";
import { productPriceSettings, saleVat, splitMoney, vatRateOf } from "@/lib/vat";

type DraftLine = SaleLineInput & { key: string };

export function SaleForm() {
  const {
    saleOpen,
    saleInitialProductId,
    saleReservationId,
    closeSale,
    openReceipt,
    rows,
    parties,
    reservations,
    settings,
  } = useInventoryContext();
  if (!saleOpen) return null;
  return (
    <SaleFormInner
      key={`${saleInitialProductId ?? "sale"}:${saleReservationId ?? ""}`}
      initialProductId={saleInitialProductId}
      initialReservationId={saleReservationId}
      close={closeSale}
      openReceipt={openReceipt}
      rows={rows}
      parties={parties}
      reservations={reservations}
      settings={settings}
    />
  );
}

function SaleFormInner({
  initialProductId,
  initialReservationId,
  close,
  openReceipt,
  rows,
  parties,
  reservations,
  settings,
}: {
  initialProductId: string | null;
  initialReservationId: string | null;
  close: () => void;
  openReceipt: (id: string) => void;
  rows: ReturnType<typeof useInventoryContext>["rows"];
  parties: ReturnType<typeof useInventoryContext>["parties"];
  reservations: ReturnType<typeof useInventoryContext>["reservations"];
  settings: Settings | undefined;
}) {
  const presetReservation = reservations.find(
    (item) => item.id === initialReservationId && item.status === "active",
  );
  const initial = rows.find((row) => row.id === (presetReservation?.productId ?? initialProductId));
  const [lines, setLines] = useState<DraftLine[]>(
    initial
      ? [{
          key: crypto.randomUUID(),
          productId: initial.id,
          quantity: presetReservation?.quantity ?? 1,
          unitPrice: initial.salePrice,
        }]
      : [],
  );
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState("");
  const [selectedProduct, setSelectedProduct] = useState("");
  const [partyId, setPartyId] = useState(presetReservation?.partyId ?? "");
  // What the shop types in the client field: an existing client is matched by name, a new one is created on save.
  const [customerName, setCustomerName] = useState(
    () => parties.find((item) => item.id === presetReservation?.partyId)?.name ?? "",
  );
  const [reservationId, setReservationId] = useState(presetReservation?.id ?? "");
  const [date, setDate] = useState(toDateInput(nowIso()));
  const closedNotice = useClosedDayNotice(date);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("non_renseigne");
  const [paymentReference, setPaymentReference] = useState("");
  // Several payment methods: null = the usual single method.
  const [splitRows, setSplitRows] = useState<SplitRow[] | null>(null);
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus>("non_requise");
  const [deliveryPlannedAt, setDeliveryPlannedAt] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("0");
  const [deliveryNote, setDeliveryNote] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Lot sale: one price for all the lines (null when each line has its own price).
  const [globalPrice, setGlobalPrice] = useState<string | null>(null);

  // Line prices actually used: typed per line, or the global price split in
  // proportion to the catalogue prices.
  const lot = useMemo(() => {
    if (globalPrice === null) return { lines, gapCents: 0 };
    const split = splitUnitPrices(
      Math.max(0, Math.round(parseAmount(globalPrice) * 100)),
      lines.map((line) => ({
        weightCents: Math.round((rows.find((row) => row.id === line.productId)?.salePrice ?? 0) * 100),
        quantity: Math.max(1, line.quantity),
      })),
      // A sale refuses a 0 € line: an article without catalogue price still gets a cent.
      1,
    );
    return {
      lines: lines.map((line, index) => ({ ...line, unitPrice: split.unitCents[index] / 100 })),
      gapCents: split.gapCents,
    };
  }, [globalPrice, lines, rows]);
  const pricedLines = lot.lines;
  // Line prices are typed HT in an HT-priced shop, at the article's own rate.
  const ttcFactorOf = (row: ProductRow | undefined) =>
    settings?.pricesAreTtc === 0 ? 1 + (row ? saleVat(row, settings).vatRate : vatRateOf(settings)) / 100 : 1;

  /** Typing one line price ends the global price: the split prices are kept as typed prices. */
  function editLinePrice(key: string, unitPrice: number) {
    // Rounded to cents as saveSale stores it, so the amount due shown here is the one saved.
    setLines(pricedLines.map((item) => (item.key === key ? { ...item, unitPrice: Math.round(unitPrice * 100) / 100 } : item)));
    setGlobalPrice(null);
  }

  const clients = parties.filter((item) => item.kind === "client");
  const activeReservations = reservations.filter(
    (item) => item.status === "active" && (!partyId || item.partyId === partyId),
  );
  const settlement = useMemo(() => {
    const price = (amount: number) =>
      splitMoney(
        amount,
        withSettings({
          vatRate: settings?.vatRate ?? 20,
          pricesAreTtc: settings?.pricesAreTtc === 0 ? 0 : 1,
        }),
      ).ttc;
    // Each line at its article's own rate; the delivery at the shop's.
    const linePrice = (line: DraftLine) => {
      const row = rows.find((item) => item.id === line.productId);
      return row ? splitMoney(line.quantity * line.unitPrice, productPriceSettings(row, settings)).ttc : price(line.quantity * line.unitPrice);
    };
    // Each line rounded on its own and the fee taken in whole cents, as saveSale
    // does: the split's "rest" must be the amount the sale will record.
    const goodsCents = pricedLines.reduce((sum, line) => sum + Math.round(linePrice(line) * 100), 0);
    const deliveryCents = Math.round(price(Math.max(0, Math.round(parseAmount(deliveryFee) * 100)) / 100) * 100);
    const depositCents = reservations.find((item) => item.id === reservationId)?.depositCents ?? 0;
    return settlementOf(goodsCents + deliveryCents, depositCents);
  }, [pricedLines, deliveryFee, reservationId, reservations, rows, settings]);

  function addLine() {
    const row = rows.find((item) => item.id === selectedProduct);
    if (!row) return;
    setLines((current) => {
      const hit = current.find((item) => item.productId === row.id);
      if (hit) return current.map((item) => item.productId === row.id ? { ...item, quantity: item.quantity + 1 } : item);
      return [...current, { key: crypto.randomUUID(), productId: row.id, quantity: 1, unitPrice: row.salePrice }];
    });
    setSelectedProduct("");
  }

  async function submit(print: boolean) {
    setBusy(true);
    setError("");
    try {
      const id = await saveSale({
        lines: pricedLines.map(({ productId, quantity, unitPrice }) => ({ productId, quantity, unitPrice })),
        date: fromDateInput(date),
        partyId: partyId || undefined,
        customerName: partyId ? undefined : customerName,
        reservationId: reservationId || undefined,
        paymentMethod,
        paymentReference,
        // The last row's amount is left out: the sale computes the rest itself.
        payments: splitRows
          ? splitRows.map((row, index) => ({
              method: row.method,
              amountCents: index < splitRows.length - 1 ? typedCents(splitRows)[index] : undefined,
              reference: row.reference,
            }))
          : undefined,
        deliveryStatus,
        deliveryPlannedAt: deliveryPlannedAt || undefined,
        deliveryAddress,
        deliveryFee: parseAmount(deliveryFee),
        deliveryNote,
        note,
      });
      close();
      if (print) openReceipt(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer la vente.");
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={close} wide title="Nouvelle vente" subtitle="Plusieurs articles, un seul bon de vente.">
      <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void submit(false); }}>
        <div className="sale-add-line">
          <Field label="Ajouter un article">
            <select value={selectedProduct} onChange={(e) => setSelectedProduct(e.target.value)}>
              <option value="">Choisir dans le stock</option>
              {rows.filter((row) => (row.sellable ?? row.available) > 0).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.reference} · {row.name} · dispo {row.sellable ?? row.available}
                </option>
              ))}
            </select>
          </Field>
          <Button type="button" variant="secondary" disabled={!selectedProduct} onClick={addLine}>Ajouter</Button>
          <Field label="Ou par référence" hint={codeError || undefined}>
            <input
              value={codeInput}
              placeholder="ex. TBL-012, puis Entrée"
              onChange={(e) => {
                setCodeInput(e.target.value);
                setCodeError("");
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !codeInput.trim()) return;
                event.preventDefault();
                const found = findByCode(codeInput, rows.filter((row) => (row.sellable ?? row.available) > 0));
                if (!found) {
                  setCodeError(`Aucun article disponible ne porte la référence « ${codeInput.trim()} ».`);
                  return;
                }
                setLines((current) =>
                  current.some((line) => line.productId === found.id)
                    ? current
                    : [...current, { key: crypto.randomUUID(), productId: found.id, quantity: 1, unitPrice: found.salePrice }],
                );
                setCodeInput("");
              }}
            />
          </Field>
        </div>
        {lines.length ? (
          <div className="sale-lines">
            {pricedLines.map((line) => {
              const row = rows.find((item) => item.id === line.productId);
              // Compared with what the customer pays (TTC), like the commission.
              const warning = belowNetWarning(row?.consignment, Math.round(line.unitPrice * line.quantity * 100 * ttcFactorOf(row)));
              return (
                <div className="sale-line" key={line.key}>
                  <div><strong>{row?.reference}</strong><span>{row?.name}</span></div>
                  <input aria-label={`Quantité ${row?.name}`} type="number" min="1" max={row?.available} step="1" value={line.quantity}
                    onChange={(e) => setLines((current) => current.map((item) => item.key === line.key ? { ...item, quantity: parseQty(e.target.value) } : item))} />
                  <input aria-label={`Prix ${row?.name}`} type="number" min="0.01" step="0.01" value={line.unitPrice}
                    onChange={(e) => editLinePrice(line.key, parseAmount(e.target.value))} />
                  <strong>{money(line.quantity * line.unitPrice)}</strong>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() =>
                      setLines((current) => {
                        const next = current.filter((item) => item.key !== line.key);
                        // Global price UI disappears below 2 lines: clear it so it does not stay secretly active.
                        if (next.length < 2) setGlobalPrice(null);
                        return next;
                      })
                    }
                  >
                    Retirer
                  </button>
                  {warning ? <small className="form-error sale-line-note">{warning}</small> : null}
                </div>
              );
            })}
          </div>
        ) : <p className="muted">Ajoutez au moins un article.</p>}
        {lines.length >= 2 ? (
          <div className="two-col">
            <label className="check-row">
              <input
                type="checkbox"
                checked={globalPrice !== null}
                // Starts from the current total of the lines, in the same unit as the line prices.
                onChange={(e) =>
                  setGlobalPrice(
                    e.target.checked
                      ? String(Math.round(lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) * 100) / 100).replace(".", ",")
                      : null,
                  )
                }
              />
              <span>
                <strong>Prix global pour ces articles</strong>
                <small>Un seul prix pour le lot, réparti selon les prix du catalogue.</small>
              </span>
            </label>
            {globalPrice !== null ? (
              <Field label="Prix global" hint={lot.gapCents ? `Écart : ${money(lot.gapCents / 100)} — ajustez un prix.` : undefined}>
                <input inputMode="decimal" value={globalPrice} onChange={(e) => setGlobalPrice(e.target.value)} />
              </Field>
            ) : null}
          </div>
        ) : null}
        <div className="two-col">
          <Field label="Client" hint="Laissez vide pour un client de passage. Un nouveau nom crée sa fiche.">
            <input
              value={customerName}
              list="sale-clients"
              placeholder="Client de passage"
              onChange={(e) => {
                const value = e.target.value;
                setCustomerName(value);
                const key = value.trim().toLocaleLowerCase("fr");
                const known = clients.find((client) => client.name.trim().toLocaleLowerCase("fr") === key);
                const nextPartyId = known?.id ?? "";
                setPartyId(nextPartyId);
                // Clear a selected reservation when the customer no longer matches its owner.
                if (reservationId) {
                  const selected = reservations.find((item) => item.id === reservationId);
                  if (selected && selected.partyId !== nextPartyId) setReservationId("");
                }
              }}
            />
            <datalist id="sale-clients">
              {clients.map((client) => (
                <option key={client.id} value={client.name} />
              ))}
            </datalist>
          </Field>
          {activeReservations.length || reservationId ? (
          <Field label="Réservation à convertir">
            <select value={reservationId} onChange={(e) => {
              const id = e.target.value;
              setReservationId(id);
              const reservation = reservations.find((item) => item.id === id);
              if (reservation) {
                setPartyId(reservation.partyId);
                setCustomerName(parties.find((item) => item.id === reservation.partyId)?.name ?? "");
                const product = rows.find((item) => item.id === reservation.productId);
                if (product) {
                  setLines((current) => {
                    const existing = current.find((item) => item.productId === product.id);
                    if (existing) return current.map((item) => item.productId === product.id ? { ...item, quantity: Math.max(item.quantity, reservation.quantity) } : item);
                    return [...current, { key: crypto.randomUUID(), productId: product.id, quantity: reservation.quantity, unitPrice: product.salePrice }];
                  });
                }
              }
            }}>
              <option value="">Aucune</option>
              {activeReservations.map((item) => {
                const row = rows.find((product) => product.id === item.productId);
                return <option key={item.id} value={item.id}>{row?.reference} · échéance {new Date(item.expiresAt).toLocaleDateString("fr-FR")}</option>;
              })}
            </select>
          </Field>
          ) : null}
        </div>
        <div className="three-col">
          <Field label="Date" hint={closedNotice}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          {splitRows ? null : (
          <Field label="Paiement">
            <select
              value={paymentMethod}
              onChange={(e) => {
                const next = e.target.value as PaymentMethod;
                setPaymentMethod(next);
                if (next !== "cheque" && next !== "virement") setPaymentReference("");
              }}
            >
              <option value="non_renseigne">Non renseigné</option><option value="especes">Espèces</option>
              <option value="carte">Carte</option><option value="virement">Virement</option>
              <option value="cheque">Chèque</option><option value="autre">Autre</option>
            </select>
          </Field>
          )}
          {!splitRows && (paymentMethod === "cheque" || paymentMethod === "virement") ? (
            <Field label={paymentMethod === "cheque" ? "N° du chèque" : "Référence du virement"}>
              <input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} />
            </Field>
          ) : null}
        </div>
        {/* Optional: nothing changes until the shop asks for several methods. */}
        {splitRows ? (
          <SplitPaymentFields
            rows={splitRows}
            setRows={setSplitRows}
            dueCents={settlement.balanceCents}
            onSingle={() => setSplitRows(null)}
          />
        ) : settlement.balanceCents > 0 ? (
          <button type="button" className="text-btn" onClick={() => setSplitRows(initialSplitRows())}>
            Payer avec plusieurs moyens
          </button>
        ) : null}
        <div className="three-col">
          <Field label="Livraison">
            <select
              value={deliveryStatus}
              onChange={(e) => {
                const next = e.target.value as DeliveryStatus;
                setDeliveryStatus(next);
                // Back to "Retrait boutique": no delivery fee may stay hidden in the total.
                if (next === "non_requise") setDeliveryFee("0");
              }}
            >
              <option value="non_requise">Retrait boutique</option><option value="a_planifier">À planifier</option>
              <option value="planifiee">Planifiée</option><option value="livree">Livrée</option>
            </select>
          </Field>
          {deliveryStatus !== "non_requise" ? (
            <>
              <Field label="Date prévue"><input type="date" value={deliveryPlannedAt} onChange={(e) => setDeliveryPlannedAt(e.target.value)} /></Field>
              <Field label="Frais de livraison"><input type="number" min="0" step="0.01" value={deliveryFee} onChange={(e) => setDeliveryFee(e.target.value)} /></Field>
            </>
          ) : null}
        </div>
        {deliveryStatus !== "non_requise" ? (
          <>
            <Field label="Adresse de livraison"><textarea rows={2} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} /></Field>
            <Field label="Note livraison"><input value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} /></Field>
          </>
        ) : null}
        <Field label="Note de vente"><textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="sale-total" aria-live="polite">
          <div>
            <span>{settlement.depositCents > 0 ? (settlement.balanceCents < 0 ? "À rembourser" : "Reste à encaisser") : "Total à encaisser"}</span>
            <strong>
              {money(
                settlement.depositCents > 0 ? Math.abs(settlement.balanceCents) / 100 : settlement.dueCents / 100,
              )}
            </strong>
          </div>
          {settlement.depositCents > 0 ? (
            <small>
              Total du bon {money(settlement.dueCents / 100)} · Acompte déjà versé {money(settlement.depositCents / 100)}
            </small>
          ) : null}
          <small>Rien n’est enregistré avant de cliquer sur « Enregistrer ».</small>
        </div>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal-actions">
          <Button type="button" variant="ghost" onClick={close}>Annuler</Button>
          <div className="page-actions">
            <Button type="submit" disabled={busy || !lines.length || lot.gapCents !== 0}>Enregistrer</Button>
            <Button type="button" variant="secondary" disabled={busy || !lines.length || lot.gapCents !== 0} onClick={() => void submit(true)}>Enregistrer et imprimer</Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
