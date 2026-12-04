"use client";

import { useState } from "react";
import { CategorySelect } from "@/components/CategorySelect";
import { SellerIdFields } from "@/components/SellerIdFields";
import { Button, Field, Modal } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { saveDeposit } from "@/lib/deposits";
import { fromDateInput, nowIso, parseAmount, toDateInput } from "@/lib/format";
import type { SellerIdentity } from "@/lib/types";

type DraftLine = {
  key: string;
  name: string;
  category: string;
  salePrice: string;
  /** "percent": commission in %, "net": amount promised to the depositor. */
  mode: "percent" | "net";
  amount: string;
  guaranteed: boolean;
};

const newLine = (): DraftLine => ({
  key: crypto.randomUUID(),
  name: "",
  category: "Autre",
  salePrice: "",
  mode: "percent",
  amount: "",
  guaranteed: false,
});

/**
 * "Nouveau dépôt" window: one depositor, several pieces, each with its sale
 * price and the shop's terms (commission in % or a promised net).
 */
export function DepositForm({ close }: { close: () => void }) {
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
  const [endDate, setEndDate] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<DraftLine[]>(() => [newLine()]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const depositors = parties.filter((item) => item.kind === "deposant");

  /** Fills the ID document of a depositor already in the address book. */
  function rememberedIdentity(name: string) {
    const known = depositors.find(
      (item) => item.name.trim().toLocaleLowerCase("fr") === name.trim().toLocaleLowerCase("fr"),
    );
    if (known?.identity) setSellerId({ birth: "", ...known.identity });
  }

  function update(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      await saveDeposit({
        date: fromDateInput(date),
        party,
        sellerId: sellerId.documentNumber ? sellerId : undefined,
        endDate: endDate || undefined,
        note,
        lines: lines.map((line) => {
          // An empty amount stays undefined so the shared check names the missing terms.
          const amount = line.amount.trim() ? parseAmount(line.amount) : undefined;
          return {
            name: line.name,
            category: line.category,
            salePrice: parseAmount(line.salePrice),
            commissionPercent: line.mode === "percent" ? amount : undefined,
            net: line.mode === "net" ? amount : undefined,
            netGuaranteed: line.mode === "net" && line.guaranteed,
          };
        }),
      });
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le dépôt.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      wide
      onClose={close}
      title="Nouveau dépôt"
      subtitle="Des pièces (meubles, vêtements…) confiées par un particulier. Chacune aura sa fiche et sa ligne au registre des achats."
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="three-col">
          <Field label="Déposant">
            <input
              value={party}
              onChange={(e) => setParty(e.target.value)}
              onBlur={() => !sellerId.documentNumber && rememberedIdentity(party)}
              list="deposants-list"
              placeholder="Nom, ou choisir dans le carnet"
            />
            <datalist id="deposants-list">
              {depositors.map((item) => (
                <option key={item.id} value={item.name} />
              ))}
            </datalist>
          </Field>
          <Field label="Date du dépôt">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Fin du contrat" hint="Facultatif. L’onglet signale les contrats échus.">
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>
        <SellerIdFields
          sellerId={sellerId}
          onChange={setSellerId}
          onOpen={() => party.trim() && !sellerId.documentNumber && rememberedIdentity(party)}
          summary="Pièce d’identité du déposant (registre des achats)"
        />

        <div className="lot-lines">
          <div className="lot-line deposit-line lot-line-head" aria-hidden="true">
            <span>Pièce</span>
            <span>Catégorie</span>
            <span>Prix de vente</span>
            <span>Pour la boutique</span>
            <span>Montant</span>
            <span />
          </div>
          {lines.map((line) => (
            <div className="lot-line deposit-line" key={line.key}>
              <input aria-label="Pièce" value={line.name} placeholder="Ex. buffet, robe" onChange={(e) => update(line.key, { name: e.target.value })} />
              <CategorySelect value={line.category} onChange={(category) => update(line.key, { category })} />
              <input aria-label="Prix de vente" inputMode="decimal" value={line.salePrice} placeholder="0,00" onChange={(e) => update(line.key, { salePrice: e.target.value })} />
              <select aria-label="Conditions" value={line.mode} onChange={(e) => update(line.key, { mode: e.target.value as DraftLine["mode"] })}>
                <option value="percent">Commission en %</option>
                <option value="net">Net promis au déposant</option>
              </select>
              <span className="deposit-amount">
                <input
                  aria-label={line.mode === "percent" ? "Commission en %" : "Net promis"}
                  inputMode="decimal"
                  value={line.amount}
                  placeholder={line.mode === "percent" ? "30" : "0,00"}
                  onChange={(e) => update(line.key, { amount: e.target.value })}
                />
                {line.mode === "net" ? (
                  <label className="inline-check" title="Le déposant touche ce net même si la pièce part moins cher.">
                    <input type="checkbox" checked={line.guaranteed} onChange={(e) => update(line.key, { guaranteed: e.target.checked })} />
                    garanti
                  </label>
                ) : null}
              </span>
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
            + Ajouter une pièce
          </Button>
        </div>
        <p className="muted">
          Si une pièce part moins cher que prévu : avec une commission en %, elle porte sur le prix payé ; avec un net
          promis, le déposant reçoit le prix payé, sauf si le net est garanti (la boutique paie alors la différence).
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
            <Button type="submit" disabled={busy}>
              Enregistrer le dépôt
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
