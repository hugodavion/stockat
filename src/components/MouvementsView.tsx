"use client";

import { inPeriod, type Period } from "@/lib/period";
import { useMemo, useState } from "react";
import { Button, Empty } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { formatDate, money, qty } from "@/lib/format";
import { isConsignmentMove, voidMovement } from "@/lib/movements";
import { voidSale } from "@/lib/sales";
import type { MovementType } from "@/lib/types";

const PAGE = 100;

export function MouvementsView() {
  const { movements, products, ready } = useInventory();
  const { openMovement, openProduct, openReceipt } = useInventoryContext();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"tous" | MovementType>("tous");
  const [period, setPeriod] = useState<Period>("tout");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState("");
  const byId = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...movements]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .filter((move) => {
        if (kind !== "tous" && move.type !== kind) return false;
        if (!inPeriod(move.date, period, from, to)) return false;
        if (!q) return true;
        const product = byId.get(move.productId);
        const hay = `${product?.reference ?? ""} ${product?.name ?? ""} ${move.party} ${move.note}`.toLowerCase();
        return hay.includes(q);
      });
  }, [movements, kind, search, byId, period, from, to]);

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
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as "tous" | MovementType);
            setShown(PAGE);
          }}
        >
          <option value="tous">Tous les mouvements</option>
          <option value="entree">Entrées seulement</option>
          <option value="sortie">Sorties seulement</option>
        </select>
        <select
          aria-label="Période"
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value as Period);
            setShown(PAGE);
          }}
        >
          <option value="tout">Toutes les dates</option>
          <option value="jour">Aujourd&apos;hui</option>
          <option value="semaine">7 derniers jours</option>
          <option value="mois">Ce mois</option>
          <option value="mois-dernier">Le mois dernier</option>
          <option value="annee">Cette année</option>
          <option value="libre">Choisir les dates…</option>
        </select>
        {period === "libre" ? (
          <span className="date-range">
            <label>
              Du <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              au <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </span>
        ) : null}
        <span className="toolbar-count">{filtered.length} ligne{filtered.length > 1 ? "s" : ""}</span>
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}

      {filtered.length === 0 ? (
        <Empty
          title={movements.length ? "Aucun mouvement sur cette période" : "Le journal est vide"}
          text={
            movements.length
              ? "Changez la période ou la recherche."
              : "Saisissez chaque achat et chaque vente ici. C'est ce qui alimente le stock et le chiffre d'affaires."
          }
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
                <th className="num">Qté</th>
                <th className="num">Prix</th>
                <th className="num">Montant</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, shown).map((move) => {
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
                        {product ? `${product.reference} · ${product.name}` : "Article archivé"}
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
                      {!move.voidedAt && !move.saleId && product?.archived !== 1 && !isConsignmentMove(move) ? <button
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
                      {!move.voidedAt && !isConsignmentMove(move) ? (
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
          {filtered.length > shown ? (
            <div className="show-more">
              <Button type="button" variant="secondary" onClick={() => setShown((value) => value + PAGE)}>
                Afficher {Math.min(PAGE, filtered.length - shown)} lignes de plus
              </Button>
              <span className="muted">
                {shown} sur {filtered.length}
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
