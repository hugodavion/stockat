"use client";

import { useMemo, useState } from "react";
import { CategorySelect } from "@/components/CategorySelect";
import { useInventoryContext } from "@/components/InventoryProvider";
import { SellerIdFields } from "@/components/SellerIdFields";
import { Button, Field, Modal } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { fromDateInput, money, nowIso, parseAmount, parseQty, toDateInput } from "@/lib/format";
import { saveLotPurchase } from "@/lib/lotPurchase";
import { splitUnitPrices } from "@/lib/lots";
import type { PaymentMethod, SellerIdentity } from "@/lib/types";

type DraftLine = { key: string; name: string; category: string; salePrice: string; quantity: string; cost: string };

const newLine = (): DraftLine => ({
  key: crypto.randomUUID(),
  name: "",
  category: "Autre",
  salePrice: "",
  quantity: "1",
  cost: "",
});

const cents = (text: string) => Math.round(parseAmount(text) * 100);

/** Cents shown in an input the French way: 45000 → "450,00". */
const amountText = (value: number) => (value / 100).toFixed(2).replace(".", ",");

/**
 * "Achat en lot" window: one seller, one total price, several objects. Each
 * object becomes an article with its own purchase line in the register; the
 * price is split by planned sale price and can be adjusted by hand.
 */
export function LotPurchaseForm() {
  const { lotPurchaseOpen, closeLotPurchase } = useInventoryContext();
  if (!lotPurchaseOpen) return null;
  return <LotPurchaseDialog close={closeLotPurchase} />;
}

function LotPurchaseDialog({ close }: { close: () => void }) {
  const { parties } = useInventory();
  const [party, setParty] = useState("");
  const [sellerId, setSellerId] = useState<SellerIdentity>({
    documentType: "",
    documentNumber: "",
    documentDate: "",
    documentAuthority: "",
    birth: "",
  });
  const [date, setDate] = useState(toDateInput(nowIso()));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine(), newLine()]);
  // Once a share is typed by hand, the shares stop following the total.
  const [manual, setManual] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const totalCents = Math.max(0, cents(total));
  // A quantity still being typed counts as 1 until it is a valid number.
  const quantityOf = (line: DraftLine) => Math.max(1, parseQty(line.quantity) || 1);
  const quantities = lines.map(quantityOf);
  const auto = useMemo(
    () =>
      splitUnitPrices(
        totalCents,
        lines.map((line) => ({ weightCents: Math.max(0, cents(line.salePrice)), quantity: Math.max(1, parseQty(line.quantity) || 1) })),
      ),
    [totalCents, lines],
  );
  const shares = manual ? lines.map((line) => Math.max(0, cents(line.cost))) : auto.unitCents;
  const gapCents = totalCents - shares.reduce((sum, unit, index) => sum + unit * quantities[index], 0);

  function rememberedIdentity(name: string) {
    const known = parties.find(
      (item) => item.kind === "fournisseur" && item.name.trim().toLocaleLowerCase("fr") === name.trim().toLocaleLowerCase("fr"),
    );
    if (known?.identity) setSellerId({ birth: "", ...known.identity });
  }

  function update(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function editShare(key: string, value: string) {
    // Freeze the current automatic shares, then change the one typed.
    if (!manual) {
      setLines((current) =>
        current.map((line, index) => ({ ...line, cost: line.key === key ? value : amountText(auto.unitCents[index]) })),
      );
      setManual(true);
      return;
    }
    update(key, { cost: value });
  }

  async function save() {
    if (!total.trim()) {
      setError("Indiquez le prix total payé pour le lot.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await saveLotPurchase({
        date: fromDateInput(date),
        party,
        sellerId: sellerId.documentNumber ? sellerId : undefined,
        paymentMethod: paymentMethod || undefined,
        total: totalCents / 100,
        note,
        lines: lines.map((line, index) => ({
          name: line.name,
          category: line.category,
          salePrice: Math.max(0, parseAmount(line.salePrice)),
          quantity: parseQty(line.quantity),
          unitCost: manual ? shares[index] / 100 : undefined,
        })),
      });
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le lot.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      onClose={close}
      title="Achat en lot"
      subtitle="Un seul prix pour plusieurs objets (débarras, succession). Chaque objet aura sa fiche et sa ligne au registre."
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="three-col">
          <Field label="Vendeur">
            <input
              value={party}
              onChange={(e) => setParty(e.target.value)}
              onBlur={() => !sellerId.documentNumber && rememberedIdentity(party)}
              list="lot-fournisseurs-list"
              placeholder="Nom, ou choisir dans le carnet"
            />
            <datalist id="lot-fournisseurs-list">
              {parties
                .filter((item) => item.kind === "fournisseur")
                .map((item) => (
                  <option key={item.id} value={item.name} />
                ))}
            </datalist>
          </Field>
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Prix total payé">
            <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0,00" />
          </Field>
        </div>
        <Field label="Mode de paiement" hint="Noté dans le registre des achats.">
          <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod | "")}>
            <option value="">Non précisé</option>
            <option value="especes">Espèces</option>
            <option value="cheque">Chèque</option>
            <option value="carte">Carte bancaire</option>
            <option value="virement">Virement</option>
            <option value="autre">Autre</option>
          </select>
        </Field>
        <SellerIdFields
          sellerId={sellerId}
          onChange={setSellerId}
          onOpen={() => party.trim() && !sellerId.documentNumber && rememberedIdentity(party)}
        />

        <div className="lot-lines">
          <div className="lot-line lot-line-head" aria-hidden="true">
            <span>Objet</span>
            <span>Catégorie</span>
            <span>Prix de vente prévu</span>
            <span>Qté</span>
            <span>Prix d&apos;achat (unité)</span>
            <span />
          </div>
          {lines.map((line, index) => (
            <div className="lot-line" key={line.key}>
              <input aria-label="Objet" value={line.name} placeholder="Ex. commode" onChange={(e) => update(line.key, { name: e.target.value })} />
              <CategorySelect value={line.category} onChange={(category) => update(line.key, { category })} />
              <input aria-label="Prix de vente prévu" inputMode="decimal" value={line.salePrice} placeholder="0,00" onChange={(e) => update(line.key, { salePrice: e.target.value })} />
              <input aria-label="Quantité" inputMode="numeric" value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value })} />
              <input
                aria-label="Prix d'achat"
                inputMode="decimal"
                value={manual ? line.cost : amountText(shares[index])}
                onChange={(e) => editShare(line.key, e.target.value)}
              />
              <button
                type="button"
                className="text-btn"
                disabled={lines.length <= 1}
                onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))}
              >
                Retirer
              </button>
            </div>
          ))}
        </div>
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={() => setLines((current) => [...current, newLine()])}>
            + Ajouter un objet
          </Button>
          {manual ? (
            <Button type="button" variant="secondary" onClick={() => setManual(false)}>
              Répartir automatiquement
            </Button>
          ) : null}
        </div>
        <p className="muted">
          {manual
            ? "Prix ajustés à la main."
            : "Le prix total est réparti selon les prix de vente prévus (à parts égales s'il n'y en a pas). Vous pouvez ajuster chaque prix."}
          {gapCents !== 0 && totalCents > 0 ? (
            <strong className="form-error"> Écart avec le prix total : {money(gapCents / 100)}. Ajustez un prix.</strong>
          ) : null}
        </p>
        <Field label="Note">
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error ? <p className="form-error">{error}</p> : null}
        <footer className="modal-actions">
          <span />
          <div className="page-actions">
            <Button type="button" variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || gapCents !== 0}>
              Enregistrer le lot
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
