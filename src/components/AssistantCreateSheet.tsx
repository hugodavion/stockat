"use client";

import { useRef, useState } from "react";
import { Button, Field } from "@/components/ui";
import type { CreateSheetPatch, CreateSheetValues } from "@/lib/assistant/engine";
import { CATEGORIES } from "@/lib/categories";
import { parseAmount, parseQty } from "@/lib/format";

function priceText(value: number | null): string {
  return value == null ? "" : String(value);
}

function readPrice(raw: string): number | null {
  if (!raw.trim()) return null;
  const value = parseAmount(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function sheetStamp(sheet: CreateSheetValues): string {
  return [
    sheet.name,
    sheet.purchasePrice,
    sheet.salePrice,
    sheet.party,
    sheet.quantity,
    sheet.category,
    sheet.movement,
    sheet.reference,
  ].join("\u001f");
}

export function AssistantCreateSheet({
  sheet,
  busy,
  onPatch,
  onConfirm,
  onCancel,
}: {
  sheet: CreateSheetValues;
  busy: boolean;
  onPatch: (patch: CreateSheetPatch) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(sheet.name);
  const [purchase, setPurchase] = useState(priceText(sheet.purchasePrice));
  const [sale, setSale] = useState(priceText(sheet.salePrice));
  const [party, setParty] = useState(sheet.party);
  const [quantity, setQuantity] = useState(String(sheet.quantity));
  const [reference, setReference] = useState(sheet.reference);
  const [seen, setSeen] = useState(() => sheetStamp(sheet));
  const stamp = sheetStamp(sheet);
  if (stamp !== seen) {
    setSeen(stamp);
    setName(sheet.name);
    setPurchase(priceText(sheet.purchasePrice));
    setSale(priceText(sheet.salePrice));
    setParty(sheet.party);
    setQuantity(String(sheet.quantity));
    setReference(sheet.reference);
  }
  const nameRef = useRef<HTMLInputElement>(null);
  const purchaseRef = useRef<HTMLInputElement>(null);
  const saleRef = useRef<HTMLInputElement>(null);
  const partyRef = useRef<HTMLInputElement>(null);
  const quantityRef = useRef<HTMLInputElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);

  function commitPricesFrom(purchaseRaw: string, saleRaw: string) {
    onPatch({
      purchasePrice: readPrice(purchaseRaw),
      salePrice: readPrice(saleRaw),
    });
  }

  function commitPrices() {
    commitPricesFrom(purchaseRef.current?.value ?? purchase, saleRef.current?.value ?? sale);
  }

  const partyLabel =
    sheet.movement === "purchase" ? "Fournisseur" : sheet.movement === "sale" ? "Client" : "Contact";

  return (
    <aside className="assistant-sheet" aria-label="Fiche en cours">
      <div className="assistant-sheet-head">
        <strong>Fiche en cours</strong>
        <p>
          {sheet.confirmable
            ? "Relisez la fiche, puis confirmez pour l'écrire dans le registre."
            : "Complétez les prix. Le chat et la fiche avancent ensemble."}
        </p>
      </div>
      <div className="assistant-sheet-fields">
        <Field label="Référence" hint="Vous la saisissez. Deux articles ne peuvent pas partager la même.">
          <input
            ref={referenceRef}
            value={reference}
            disabled={busy}
            placeholder="ex. TBL-012"
            autoComplete="off"
            onChange={(event) => setReference(event.target.value)}
            onBlur={() => {
              const value = (referenceRef.current?.value ?? reference).trim();
              if (value.toLocaleUpperCase("fr") !== sheet.reference) onPatch({ reference: value });
            }}
          />
        </Field>
        <Field label="Nom">
          <input
            ref={nameRef}
            value={name}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              setName(value);
              if (value.trim() && value.trim() !== sheet.name) onPatch({ name: value });
            }}
            onBlur={() => {
              const value = (nameRef.current?.value ?? name).trim();
              if (value && value !== sheet.name) onPatch({ name: value });
            }}
          />
        </Field>
        <Field label="Catégorie">
          <select
            value={sheet.category}
            disabled={busy}
            onChange={(event) => onPatch({ category: event.target.value })}
          >
            {CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </Field>
        <div className="two-col">
          <Field label="Prix d'achat">
            <input
              ref={purchaseRef}
              inputMode="decimal"
              value={purchase}
              disabled={busy}
              onChange={(event) => setPurchase(event.target.value)}
              onBlur={commitPrices}
            />
          </Field>
          <Field label="Prix de vente">
            <input
              ref={saleRef}
              inputMode="decimal"
              value={sale}
              disabled={busy}
              onChange={(event) => setSale(event.target.value)}
              onBlur={commitPrices}
            />
          </Field>
        </div>
        <div className="two-col">
          <Field label="Quantité">
            <input
              ref={quantityRef}
              inputMode="numeric"
              value={quantity}
              disabled={busy}
              onChange={(event) => setQuantity(event.target.value)}
              onBlur={() => {
                const next = Math.max(1, parseQty(quantityRef.current?.value ?? quantity) || 1);
                setQuantity(String(next));
                if (next !== sheet.quantity) onPatch({ quantity: next });
              }}
            />
          </Field>
          <Field label="Mouvement">
            <select
              value={sheet.movement}
              disabled={busy}
              onChange={(event) =>
                onPatch({ movement: event.target.value as CreateSheetValues["movement"] })
              }
            >
              <option value="">Fiche seule</option>
              <option value="purchase">Achat</option>
              <option value="sale">Vente</option>
            </select>
          </Field>
        </div>
        <Field label={partyLabel}>
          <input
            ref={partyRef}
            value={party}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              setParty(value);
              if (value.trim() !== sheet.party) onPatch({ party: value });
            }}
            onBlur={() => {
              const value = (partyRef.current?.value ?? party).trim();
              if (value !== sheet.party) onPatch({ party: value });
            }}
          />
        </Field>
      </div>
      <div className="assistant-sheet-actions">
        {sheet.confirmable ? (
          <>
            <Button type="button" disabled={busy} onClick={onConfirm}>
              Oui, enregistrer cette ligne
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
              Non, ne rien écrire
            </Button>
          </>
        ) : (
          <p className="assistant-sheet-hint">
            {sheet.purchasePrice == null || sheet.salePrice == null
              ? sheet.reference.trim()
                ? "Prix d'achat et prix de vente pour proposer l'enregistrement."
                : "Prix d'achat, prix de vente et référence pour proposer l'enregistrement."
              : "Saisissez la référence pour proposer l'enregistrement."}
          </p>
        )}
      </div>
    </aside>
  );
}
