"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { DepositForm } from "@/components/DepositForm";
import { DepositPrint, type DepositDoc } from "@/components/DepositPrint";
import { Button, Empty, Field, Modal } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { CONSIGNMENT_STATE_LABEL, consignmentState, saleOwedCents, termsText, type ConsignmentState } from "@/lib/consignment";
import { cancelPayout, recordPayout, returnToDepositor } from "@/lib/deposits";
import { formatDate, money, parseAmount } from "@/lib/format";
import type { PaymentMethod, Product } from "@/lib/types";

type Piece = { product: Product; state: ConsignmentState; owedCents: number };

/**
 * "Dépôt-vente" tab: pieces left by depositors, grouped by depositor, with
 * what is owed and the payout / return actions.
 */
export function ConsignmentView() {
  const { products, movements, parties, settings, ready } = useInventory();
  const [creating, setCreating] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [paying, setPaying] = useState<Piece | null>(null);
  const [message, setMessage] = useState("");
  const [printDoc, setPrintDoc] = useState<DepositDoc | null>(null);

  const groups = useMemo(() => {
    const now = new Date();
    const byParty = new Map<string, Piece[]>();
    for (const product of products) {
      const state = consignmentState(product, movements, now);
      if (!state) continue;
      const piece = { product, state, owedCents: saleOwedCents(product, movements) };
      const list = byParty.get(product.consignment!.partyId) ?? [];
      list.push(piece);
      byParty.set(product.consignment!.partyId, list);
    }
    return [...byParty.entries()]
      .map(([partyId, pieces]) => ({
        partyId,
        name: parties.find((item) => item.id === partyId)?.name ?? "Déposant inconnu",
        pieces: pieces.sort((a, b) => a.product.reference.localeCompare(b.product.reference)),
        dueCents: pieces.filter((piece) => piece.state === "a_reverser").reduce((sum, piece) => sum + piece.owedCents, 0),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [products, movements, parties]);

  // "En cours" hides what is settled: paid out or handed back.
  const visible = groups
    .map((group) => ({
      ...group,
      pieces: showAll ? group.pieces : group.pieces.filter((piece) => piece.state !== "reverse" && piece.state !== "rendu"),
    }))
    .filter((group) => group.pieces.length);

  async function run(action: () => Promise<void>, done: string) {
    setMessage("");
    try {
      await action();
      setMessage(done);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Action impossible.");
    }
  }

  if (!ready) return <div className="page-loading">Chargement…</div>;

  return (
    <div className="page">
      <header className="page-head no-print">
        <div>
          <p className="eyebrow">Meubles confiés</p>
          <h1>Dépôt-vente</h1>
          <p className="page-hint">
            Les meubles laissés par des particuliers pour que vous les vendiez. Ils se vendent avec la fenêtre Vendre
            habituelle ; seule votre commission compte dans le chiffre d&apos;affaires. Le reste est à reverser au
            déposant.
          </p>
        </div>
        <div className="page-actions">
          <Button onClick={() => setCreating(true)} disabled={!settings?.consignment}>
            Nouveau dépôt
          </Button>
        </div>
      </header>

      {!settings?.consignment ? (
        <p className="form-error" role="status">
          Le dépôt-vente est désactivé. <Link href="/parametres">Activez-le dans Réglages</Link> pour enregistrer un
          dépôt.
        </p>
      ) : null}

      <div className="toolbar no-print">
        <select aria-label="Meubles affichés" value={showAll ? "tout" : "cours"} onChange={(e) => setShowAll(e.target.value === "tout")}>
          <option value="cours">En cours</option>
          <option value="tout">Tout, reversés et rendus compris</option>
        </select>
      </div>
      {message ? <p className="toast no-print">{message}</p> : null}

      {visible.length === 0 ? (
        <Empty title="Aucun meuble en dépôt" text="Enregistrez un dépôt avec le bouton « Nouveau dépôt »." />
      ) : (
        visible.map((group) => (
          <section className="deposit-group" key={group.partyId}>
            <h2>
              {group.name}
              {group.dueCents ? <span className="muted">À reverser : {money(group.dueCents / 100)}</span> : null}
              <button type="button" className="text-btn no-print" onClick={() => setPrintDoc({ kind: "statement", partyId: group.partyId })}>
                Relevé
              </button>
            </h2>
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>Réf.</th>
                    <th>Meuble</th>
                    <th>Prix</th>
                    <th>Conditions</th>
                    <th>Fin du contrat</th>
                    <th>État</th>
                    <th>Dû au déposant</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {group.pieces.map((piece) => {
                    const { product, state } = piece;
                    const terms = product.consignment!;
                    return (
                      <tr key={product.id} className={state === "echu" ? "is-late" : ""}>
                        <td>{product.reference}</td>
                        <td>{product.name}</td>
                        <td>{money(product.salePrice)}</td>
                        <td>{termsText(product)}</td>
                        <td>{terms.endDate ? formatDate(terms.endDate) : ""}</td>
                        <td>
                          {CONSIGNMENT_STATE_LABEL[state]}
                          {state === "reverse" && terms.paidAt ? ` le ${formatDate(terms.paidAt)}` : ""}
                        </td>
                        <td>
                          {state === "a_reverser" ? money(piece.owedCents / 100) : ""}
                          {state === "reverse" ? money((terms.paidCents ?? 0) / 100) : ""}
                        </td>
                        <td className="row-actions">
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => setPrintDoc({ kind: "slip", depositId: terms.depositId, partyId: terms.partyId })}
                          >
                            Bon de dépôt
                          </button>
                          {state === "a_reverser" ? (
                            <button type="button" className="text-btn" onClick={() => setPaying(piece)}>
                              Reverser
                            </button>
                          ) : null}
                          {state === "reverse" ? (
                            <button
                              type="button"
                              className="text-btn"
                              onClick={() => void run(() => cancelPayout(product.id), "Reversement annulé.")}
                            >
                              Annuler le reversement
                            </button>
                          ) : null}
                          {state === "en_depot" || state === "echu" ? (
                            <button
                              type="button"
                              className="text-btn"
                              onClick={() => {
                                if (window.confirm(`Rendre « ${product.name} » au déposant ? Il sortira du stock.`)) {
                                  void run(() => returnToDepositor(product.id), "Meuble rendu au déposant.");
                                }
                              }}
                            >
                              Rendre
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}

      {creating ? <DepositForm close={() => setCreating(false)} /> : null}
      {printDoc ? <DepositPrint doc={printDoc} close={() => setPrintDoc(null)} /> : null}
      {paying ? (
        <PayoutDialog
          piece={paying}
          close={() => setPaying(null)}
          done={(cents, method) =>
            run(() => recordPayout(paying.product.id, cents, method), "Reversement enregistré.").then(() => setPaying(null))
          }
        />
      ) : null}
    </div>
  );
}

/** Asks the amount paid to the depositor (prefilled with what is owed) and how. */
function PayoutDialog({
  piece,
  close,
  done,
}: {
  piece: Piece;
  close: () => void;
  done: (cents: number, method?: PaymentMethod) => Promise<void>;
}) {
  const [amount, setAmount] = useState((piece.owedCents / 100).toFixed(2).replace(".", ","));
  const [method, setMethod] = useState<PaymentMethod | "">("");
  return (
    <Modal open onClose={close} title="Reverser au déposant" subtitle={piece.product.name}>
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void done(Math.round(parseAmount(amount) * 100), method || undefined);
        }}
      >
        <div className="two-col">
          <Field label="Montant reversé" hint={`Dû : ${money(piece.owedCents / 100)}`}>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Mode de paiement">
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | "")}>
              <option value="">Non précisé</option>
              <option value="especes">Espèces</option>
              <option value="cheque">Chèque</option>
              <option value="virement">Virement</option>
              <option value="autre">Autre</option>
            </select>
          </Field>
        </div>
        <footer className="modal-actions">
          <span />
          <div className="page-actions">
            <Button type="button" variant="secondary" onClick={close}>
              Annuler
            </Button>
            <Button type="submit">Enregistrer le reversement</Button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
