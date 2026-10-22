"use client";

import { useMemo, useState } from "react";
import { Button, Empty } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { formatDate, money, qty } from "@/lib/format";
import { voidMovement } from "@/lib/movements";
import { voidSale } from "@/lib/sales";
import type { MovementType } from "@/lib/types";

export function MouvementsView() {
  const { movements, products, ready } = useInventory();
  const { openMovement, openProduct, openReceipt } = useInventoryContext();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"tous" | MovementType>("tous");
  const [error, setError] = useState("");
  const byId = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...movements]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .filter((move) => {
        if (kind !== "tous" && move.type !== kind) return false;
        if (!q) return true;
        const product = byId.get(move.productId);
        const hay = `${product?.reference ?? ""} ${product?.name ?? ""} ${move.party} ${move.note}`.toLowerCase();
        return hay.includes(q);
      });
  }, [movements, kind, search, byId]);

  async function cancel(id: string) {
    const movement = movements.find((item) => item.id === id);
    if (
      !(await confirmAction({
        title: "Annuler ce mouvement",
        text: "Le mouvement restera dans le journal, mais ne comptera plus dans le stock ni le chiffre d’affaires.",
        confirmLabel: "Annuler le mouvement",
        danger: true,
      }))
    ) {
      return;
    }
    try {
      if (movement?.saleId) await voidSale(movement.saleId);
      else await voidMovement(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’annuler le mouvement.");
    }
  }

  if (!ready) return <div className="page-loading">Chargement du journal...</div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Journal des mouvements</p>
          <h1>Entrées et sorties</h1>
        </div>
        <div className="page-actions">
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
          <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
            Vente
          </Button>
        </div>
      </header>

      <div className="toolbar">
        <input
          className="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Article, client, fournisseur..."
        />
        <select value={kind} onChange={(e) => setKind(e.target.value as "tous" | MovementType)}>
          <option value="tous">Tous les mouvements</option>
          <option value="entree">Entrées seulement</option>
          <option value="sortie">Sorties seulement</option>
        </select>
        <span className="toolbar-count">{filtered.length} ligne{filtered.length > 1 ? "s" : ""}</span>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {filtered.length === 0 ? (
        <Empty
          title="Le journal est vide"
          text="Saisissez chaque achat et chaque vente ici. C'est ce qui alimente le stock et le chiffre d'affaires."
          action={
            <Button onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
              Enregistrer un mouvement
            </Button>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Date</th>
                <th>Article</th>
                <th>Type</th>
                <th>Tiers</th>
                <th className="num">Qte</th>
                <th className="num">Prix</th>
                <th className="num">Montant</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((move) => {
                const product = byId.get(move.productId);
                return (
                  <tr key={move.id} className={move.voidedAt ? "is-voided" : undefined}>
                    <td>{formatDate(move.date)}</td>
                    <td>
                      <button
                        type="button"
                        className="linkish"
                        onClick={() => product && openProduct(product.id)}
                      >
                        {product ? `${product.reference} · ${product.name}` : "Article archive"}
                      </button>
                      {move.note ? <small className="block-note">{move.note}</small> : null}
                    </td>
                    <td>
                      <span className={`pill ${move.type}`}>
                        {move.voidedAt ? "Annulé" : `${TYPE_LABEL[move.type]} · ${REASON_LABEL[move.reason]}`}
                      </span>
                    </td>
                    <td>{move.party || "-"}</td>
                    <td className="num">
                      {move.type === "entree" ? "+" : "-"}
                      {qty(move.quantity)}
                    </td>
                    <td className="num">{money(move.unitPrice)}</td>
                    <td className="num">{money(move.unitPrice * move.quantity)}</td>
                    <td className="num">
                      {!move.voidedAt && move.type === "sortie" && move.reason === "vente" ? (
                        <button type="button" className="text-btn" onClick={() => openReceipt(move.saleId ?? move.id)}>
                          Bon de vente
                        </button>
                      ) : null}
                      {!move.voidedAt && !move.saleId && product?.archived !== 1 ? <button
                        type="button"
                        className="text-btn"
                        onClick={() =>
                          openMovement({
                            movementId: move.id,
                            productId: move.productId,
                            type: move.type,
                            reason: move.reason,
                          })
                        }
                      >
                        Corriger
                      </button> : null}
                      {!move.voidedAt ? (
                        <button type="button" className="text-btn" onClick={() => void cancel(move.id)}>
                          Annuler
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
