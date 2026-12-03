"use client";

import { useMemo, useState } from "react";
import { Button, Field, Modal } from "@/components/ui";
import { useInventoryContext, type MovementPreset } from "@/components/InventoryProvider";
import { ENTRY_REASONS, EXIT_REASONS, REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { fromDateInput, money, nowIso, parseAmount, parseQty, qty, toDateInput } from "@/lib/format";
import { useInventory } from "@/hooks/useInventory";
import { useClosedDayNotice } from "@/hooks/useClosedDayNotice";
import { saveMovement } from "@/lib/movements";
import type { Movement, MovementReason, MovementType, PaymentMethod, Product, SellerIdentity } from "@/lib/types";
import type { ProductRow } from "@/lib/types";

export function MovementForm() {
  const { movementPreset, closeMovement, openReceipt, openProduct } = useInventoryContext();
  const { products, movements, rows, parties } = useInventory();
  if (!movementPreset) return null;
  const editing = movementPreset.movementId
    ? movements.find((item) => item.id === movementPreset.movementId)
    : undefined;
  return (
    <MovementFormInner
      key={movementPreset.movementId ?? `${movementPreset.type ?? ""}-${movementPreset.productId ?? ""}-${movementPreset.reason ?? ""}`}
      preset={movementPreset}
      editing={editing}
      closeMovement={closeMovement}
      openReceipt={openReceipt}
      openProduct={openProduct}
      products={products}
      rows={rows}
      parties={parties}
    />
  );
}

function MovementFormInner({
  preset,
  editing,
  closeMovement,
  openReceipt,
  openProduct,
  products,
  rows,
  parties,
}: {
  preset: MovementPreset;
  editing?: Movement;
  closeMovement: () => void;
  openReceipt: (id: string) => void;
  openProduct: (id?: string) => void;
  products: Product[];
  rows: ProductRow[];
  parties: ReturnType<typeof useInventory>["parties"];
}) {
  const nextType = editing?.type ?? preset.type ?? "sortie";
  const product = products.find((item) => item.id === (editing?.productId ?? preset.productId));
  const [type, setType] = useState<MovementType>(nextType);
  const [productId, setProductId] = useState(editing?.productId ?? preset.productId ?? "");
  const [query, setQuery] = useState("");
  const [reason, setReason] = useState<MovementReason>(
    editing?.reason ?? preset.reason ?? (nextType === "entree" ? "achat" : "vente"),
  );
  const [quantity, setQuantity] = useState(editing ? String(editing.quantity) : "1");
  const [unitPrice, setUnitPrice] = useState(
    editing
      ? String(editing.unitPrice)
      : product
        ? String(nextType === "entree" ? product.purchasePrice : product.salePrice)
        : "",
  );
  const [date, setDate] = useState(toDateInput(editing?.date ?? nowIso()));
  const closedNotice = useClosedDayNotice(date, type === "sortie" && reason === "vente");
  const [party, setParty] = useState(editing?.party ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">(editing?.paymentMethod ?? "");
  const [sellerId, setSellerId] = useState<SellerIdentity>(
    editing?.sellerId ?? { documentType: "", documentNumber: "", documentDate: "", documentAuthority: "", birth: "" },
  );
  const isPurchase = type === "entree" && reason === "achat";

  function rememberedIdentity(name: string) {
    const known = parties.find(
      (item) => item.kind === "fournisseur" && item.name.trim().toLocaleLowerCase("fr") === name.trim().toLocaleLowerCase("fr"),
    );
    if (known?.identity) setSellerId({ birth: "", ...known.identity });
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const reasons = type === "entree" ? ENTRY_REASONS : EXIT_REASONS;
  const chosen = rows.find((item) => item.id === productId);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.slice(0, 8);
    return rows
      .filter(
        (item) =>
          item.reference.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [query, rows]);

  function selectProduct(id: string) {
    const next = products.find((item) => item.id === id);
    setProductId(id);
    setQuery("");
    if (next) {
      setUnitPrice(String(type === "entree" ? next.purchasePrice : next.salePrice));
    }
  }

  function switchType(next: MovementType) {
    setType(next);
    setReason(next === "entree" ? "achat" : "vente");
    if (chosen) {
      setUnitPrice(String(next === "entree" ? chosen.purchasePrice : chosen.salePrice));
    }
  }

  async function save(print = false) {
    if (!productId) {
      setError("Choisissez un article.");
      return;
    }
    const amount = parseQty(quantity);
    if (amount <= 0) {
      setError("La quantité doit être au moins 1.");
      return;
    }
    const selected = products.find((item) => item.id === productId);
    if (!selected) {
      setError("Article introuvable.");
      return;
    }
    if (!date) {
      setError("Choisissez une date valide.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const id = await saveMovement({
        editingId: editing?.id,
        productId,
        type,
        reason,
        quantity: amount,
        unitPrice: parseAmount(unitPrice),
        date: fromDateInput(date),
        party,
        note,
        paymentMethod: isPurchase && paymentMethod ? paymentMethod : undefined,
        sellerId: isPurchase ? sellerId : undefined,
      });
      closeMovement();
      if (print && type === "sortie" && reason === "vente") {
        openReceipt(id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer le mouvement.");
      setBusy(false);
    }
  }

  if (!editing && products.length === 0) {
    return (
      <Modal
        open
        onClose={closeMovement}
        title={type === "entree" ? "Achat" : "Vente"}
        subtitle="Il faut d'abord une fiche article."
      >
        <p>
          {type === "entree"
            ? "Achat note une entrée de stock sur un meuble déjà au catalogue. Créez d'abord la fiche."
            : "Vendre sort un meuble déjà au catalogue. Créez d'abord la fiche."}
        </p>
        <div className="modal-actions">
          <Button
            onClick={() => {
              closeMovement();
              openProduct();
            }}
          >
            Nouvel article
          </Button>
          <Button type="button" variant="ghost" onClick={closeMovement}>
            Fermer
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={closeMovement}
      title={editing ? "Corriger un mouvement" : type === "entree" ? "Achat" : "Vente"}
      subtitle={
        editing
          ? "La correction met le stock et le chiffre d'affaires a jour."
          : "Sur un meuble déjà au catalogue. Pour un meuble qui n'existe pas encore, créez d'abord la fiche."
      }
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="type-switch" role="group" aria-label="Type de mouvement">
          <button
            type="button"
            className={type === "entree" ? "on entry" : "entry"}
            aria-pressed={type === "entree"}
            onClick={() => switchType("entree")}
          >
            Entrée de stock / Achat
          </button>
          <button
            type="button"
            className={type === "sortie" ? "on exit" : "exit"}
            aria-pressed={type === "sortie"}
            onClick={() => switchType("sortie")}
          >
            Sortie / Vente
          </button>
        </div>

        <fieldset className="field">
          <legend className="field-label">Article</legend>
          <span className="field-control">
          {chosen ? (
            <div className="picked">
              <div>
                <strong>{chosen.reference}</strong>
                <span>{chosen.name}</span>
              </div>
              <em className={chosen.isAlert ? "alert-text" : ""}>
                Dispo {qty(chosen.available)}
              </em>
              <button type="button" className="text-btn" onClick={() => setProductId("")}>
                Changer
              </button>
            </div>
          ) : (
            <>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher une référence ou un nom"
              />
              <ul className="suggest">
                {matches.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => selectProduct(item.id)}>
                      <strong>{item.reference}</strong>
                      <span>{item.name}</span>
                      <em>Dispo {qty(item.available)}</em>
                    </button>
                  </li>
                ))}
                {matches.length === 0 ? <li className="muted">Aucun article</li> : null}
              </ul>
            </>
          )}
          </span>
        </fieldset>

        <div className="two-col">
          <Field label="Motif">
            <select value={reason} onChange={(e) => setReason(e.target.value as MovementReason)}>
              {reasons.map((item) => (
                <option key={item} value={item}>
                  {REASON_LABEL[item]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantité">
            <input type="number" inputMode="numeric" min="1" step="1" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </Field>
        </div>
        <div className="two-col">
          <Field
            label="Prix unitaire"
            hint={type === "sortie" && reason === "vente" ? "Ce montant entre dans le chiffre d'affaires." : undefined}
          >
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
            />
          </Field>
          <Field label="Date" hint={closedNotice}>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <Field label={type === "entree" ? "Fournisseur" : "Client"}>
          <input
            value={party}
            onChange={(e) => setParty(e.target.value)}
            onBlur={() => isPurchase && !sellerId.documentNumber && rememberedIdentity(party)}
            list={type === "entree" ? "fournisseurs-list" : "clients-list"}
            placeholder="Nom, ou choisir dans le carnet"
          />
          <datalist id="clients-list">
            {parties
              .filter((item) => item.kind === "client")
              .map((item) => (
                <option key={item.id} value={item.name} />
              ))}
          </datalist>
          <datalist id="fournisseurs-list">
            {parties
              .filter((item) => item.kind === "fournisseur")
              .map((item) => (
                <option key={item.id} value={item.name} />
              ))}
          </datalist>
        </Field>
        {isPurchase ? (
          <>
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
            <details className="seller-id" open={Boolean(sellerId.documentNumber)}>
              <summary onClick={() => party.trim() && !sellerId.documentNumber && rememberedIdentity(party)}>
                Acheté à un particulier ? Sa pièce d&apos;identité (registre des achats)
              </summary>
              <div className="two-col">
                <Field label="Nature de la pièce">
                  <select value={sellerId.documentType} onChange={(e) => setSellerId({ ...sellerId, documentType: e.target.value })}>
                    <option value="">Choisir</option>
                    <option>Carte d&apos;identité</option>
                    <option>Passeport</option>
                    <option>Permis de conduire</option>
                    <option>Titre de séjour</option>
                    <option>Autre</option>
                  </select>
                </Field>
                <Field label="Numéro">
                  <input value={sellerId.documentNumber} onChange={(e) => setSellerId({ ...sellerId, documentNumber: e.target.value })} />
                </Field>
                <Field label="Délivrée le">
                  <input type="date" value={sellerId.documentDate} onChange={(e) => setSellerId({ ...sellerId, documentDate: e.target.value })} />
                </Field>
                <Field label="Par (autorité)">
                  <input
                    value={sellerId.documentAuthority}
                    placeholder="Préfecture de..."
                    onChange={(e) => setSellerId({ ...sellerId, documentAuthority: e.target.value })}
                  />
                </Field>
              </div>
              <Field label="Date et lieu de naissance du vendeur">
                <input
                  value={sellerId.birth ?? ""}
                  placeholder="12/03/1958 à Lyon"
                  onChange={(e) => setSellerId({ ...sellerId, birth: e.target.value })}
                />
              </Field>
              <p className="muted">
                Reprise automatiquement au prochain achat au même vendeur. L&apos;adresse vient de sa fiche.
              </p>
            </details>
          </>
        ) : null}
        <Field label="Note">
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>

        {chosen ? (
          <p className="recap recap-box">
            {type === "sortie" && reason === "vente" ? "Vente" : TYPE_LABEL[type] + " · " + REASON_LABEL[reason]}
            {` · ${chosen.reference} · ${chosen.name}`}
            {` · ${qty(parseQty(quantity))} × ${money(parseAmount(unitPrice))}`}
            {` · total ${money(parseQty(quantity) * parseAmount(unitPrice))}`}
            {party.trim() ? ` · ${type === "entree" ? "fournisseur" : "client"} ${party.trim()}` : " · sans nom"}
            {` · stock apres ${qty(
              (() => {
                let after = chosen.available;
                if (editing && editing.productId === chosen.id) {
                  after += editing.type === "sortie" ? editing.quantity : -editing.quantity;
                }
                after += type === "sortie" ? -parseQty(quantity) : parseQty(quantity);
                return after;
              })(),
            )}. Rien n'est ecrit tant que vous n'enregistrez pas.`}
          </p>
        ) : null}
        {error ? <p className="form-error">{error}</p> : null}

        <footer className="modal-actions">
          <span />
          <div className="page-actions">
            {type === "sortie" && reason === "vente" ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void save(true)}>
                {editing ? "Enregistrer et voir le bon" : "Enregistrer et imprimer"}
              </Button>
            ) : null}
            <Button type="submit" disabled={busy}>
              {editing
                ? "Enregistrer la correction"
                : type === "entree"
                  ? "Enregistrer l'entrée"
                  : "Enregistrer la sortie"}
            </Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
