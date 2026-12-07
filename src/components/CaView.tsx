"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ReceiptsBookView } from "@/components/ReceiptsBookView";
import { Empty } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import { formatDate, money, monthKey, qty } from "@/lib/format";
import { deliveryOf } from "@/lib/settlement";
import { collectedVat, rateLabel } from "@/lib/vat";
import { addMargins, EMPTY_MARGINS, MARGIN_MODES, marginLabel, marginModeOf, pickMargin, revenueParts, saleMargins } from "@/lib/margin";
import { deliveryLine, deliveryMargins, saleCost, saleRevenue } from "@/lib/stock";
import { shopMoney, shopSale } from "@/lib/consignment";

type Period = "mois" | "annee" | "tout";

export function CaView() {
  const { movements, products, sales: saleDocs, stats, settings, ready } = useInventory();
  const marginMode = marginModeOf(settings);
  const { openProduct, openReceipt } = useInventoryContext();
  const [period, setPeriod] = useState<Period>("mois");
  // The receipts book is a tab of this page rather than a new menu entry.
  const [tab, setTab] = useState<"ca" | "livre">("ca");
  const byId = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);

  const sales = useMemo(() => {
    const now = new Date();
    return movements
      .filter((move) => !move.voidedAt && move.type === "sortie" && move.reason === "vente")
      .filter((move) => {
        const d = new Date(move.date);
        if (period === "mois") return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
        if (period === "annee") return d.getFullYear() === now.getFullYear();
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [movements, period]);

  const totals = useMemo(() => {
    const now = new Date();
    let revenue = 0;
    let cost = 0;
    let margins = EMPTY_MARGINS;
    let ht = 0;
    let vat = 0;
    let vatDueOnMargin = 0;
    let ttc = 0;
    const rates = new Set<number>();
    for (const sold of sales) {
      // Consigned pieces count for their commission only.
      const move = shopSale(sold);
      revenue += Number.isSafeInteger(move.unitPriceCents)
        ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
        : move.unitPrice * move.quantity;
      const moveCost = saleCost(move, byId);
      cost += moveCost;
      margins = addMargins(margins, saleMargins(sold, moveCost, settings));
      // HT + collected VAT + VAT due on the margin = TTC; no VAT collected on margin-scheme lines.
      const parts = revenueParts(sold, moveCost, settings);
      ht += parts.ht;
      ttc += parts.ttc;
      vat += parts.vat;
      vatDueOnMargin += parts.vatDueOnMargin;
      const collected = collectedVat(move, settings);
      if (collected.rate !== null) rates.add(collected.rate);
    }
    for (const sale of saleDocs) {
      if (sale.status === "voided" || !sale.deliveryFeeCents) continue;
      const d = new Date(sale.date);
      const inPeriod = period === "tout"
        || (period === "annee" && d.getFullYear() === now.getFullYear())
        || (period === "mois" && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth());
      if (!inPeriod) continue;
      const sample = sales.find((move) => move.saleId === sale.id && !move.voidedAt);
      const part = deliveryOf(sale, sample, settings);
      margins = addMargins(margins, deliveryMargins(part));
      revenue += part.entered;
      ht += part.ht;
      vat += part.vat;
      ttc += part.ttc;
      if (part.vat) rates.add(sale.deliveryVatRate ?? sample?.vatRate ?? 20);
    }
    return {
      revenue,
      cost,
      margins,
      margin: pickMargin(margins, settings?.marginMode),
      count: sales.length,
      ht,
      vat,
      vatDueOnMargin,
      ttc,
      rates: [...rates],
    };
  }, [sales, saleDocs, byId, period, settings]);

  const byProduct = useMemo(() => {
    const map = new Map<string, { name: string; reference: string; qty: number; revenue: number; margin: number }>();
    for (const move of sales) {
      const product = byId.get(move.productId);
      const key = move.productId;
      const current = map.get(key) ?? {
        name: product?.name ?? "Article archivé",
        reference: product?.reference ?? "",
        qty: 0,
        revenue: 0,
        margin: 0,
      };
      const revenue = saleRevenue(move);
      const cost = Number.isSafeInteger(move.unitCostCents)
        ? ((move.unitCostCents ?? 0) * move.quantity) / 100
        : (move.unitCost ?? product?.purchasePrice ?? 0) * move.quantity;
      current.qty += move.quantity;
      current.revenue += revenue;
      current.margin += revenue - cost;
      map.set(key, current);
    }
    return [...map.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  }, [sales, byId]);

  if (!ready) return <div className="page-loading">Chargement du chiffre d'affaires...</div>;

  const tabs = (
    <div className="segmented no-print" role="group" aria-label="Vue">
      <button type="button" className={tab === "ca" ? "on" : ""} onClick={() => setTab("ca")}>
        Chiffre d&apos;affaires
      </button>
      <button type="button" className={tab === "livre" ? "on" : ""} onClick={() => setTab("livre")}>
        Livre des recettes
      </button>
    </div>
  );

  if (tab === "livre") {
    return (
      <div className="page">
        <header className="page-head no-print">
          <div>
            <p className="eyebrow">Ventes</p>
            <h1>Livre des recettes</h1>
          </div>
          {tabs}
        </header>
        <ReceiptsBookView />
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Ventes</p>
          <h1>Chiffre d'affaires</h1>
        </div>
        {tabs}
        <div className="segmented" role="group" aria-label="Période">
          {(
            [
              ["mois", "Ce mois"],
              ["annee", "Cette année"],
              ["tout", "Depuis le début"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className={period === id ? "on" : ""} onClick={() => setPeriod(id)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      <section className="stat-grid">
        <article className="stat-card">
          <span>Chiffre d'affaires TTC</span>
          <strong>{money(totals.ttc)}</strong>
          <em>{totals.count} vente{totals.count > 1 ? "s" : ""}</em>
        </article>
        <article className="stat-card">
          <span>Chiffre d'affaires HT</span>
          <strong>{money(totals.ht)}</strong>
          <em>
            {totals.rates.length === 1
              ? `TVA collectée ${rateLabel(totals.rates[0])}`
              : totals.rates.length > 1
                ? "TVA collectée (taux multiples)"
                : "TVA collectée"}{" "}
            : {money(totals.vat)}
            {/* Shown so that HT + VAT adds up to the TTC figure. */}
            {totals.vatDueOnMargin > 0 ? ` · TVA due sur la marge : ${money(totals.vatDueOnMargin)}` : null}
          </em>
        </article>
        <article className="stat-card">
          <span>{marginLabel(marginMode)}</span>
          <strong>{money(totals.margin)}</strong>
          <em>Cout d'achat {money(totals.cost)}</em>
        </article>
        <article className="stat-card">
          <span>Ventes</span>
          <strong>{qty(totals.count)}</strong>
        </article>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>La marge selon votre régime de TVA</h2>
          <Link href="/parametres">Choisir la marge mise en avant</Link>
        </div>
        <div className="margin-compare">
          {MARGIN_MODES.map((item) => (
            <article key={item.id} className={item.id === marginMode ? "is-current" : undefined}>
              <span>
                {item.label}
                {item.id === marginMode ? <small> · mise en avant</small> : null}
              </span>
              <strong>{money(pickMargin(totals.margins, item.id))}</strong>
              <em>{item.hint}</em>
              {item.id === "tva-marge" ? <em>TVA due sur la marge : {money(totals.margins.vatDueOnMargin)}</em> : null}
            </article>
          ))}
        </div>
      </section>

      <div className="dash-split">
        <section className="panel">
          <div className="panel-head">
            <h2>Par mois</h2>
          </div>
          <ul className="month-table">
            {stats.months.map((item) => (
              <li key={item.key} className={item.key === monthKey(new Date().toISOString()) ? "current" : ""}>
                <span>{item.label}</span>
                <span>{money(item.revenue)}</span>
                <span className="muted">marge {money(item.margin)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <div className="panel-head">
            <h2>Meilleures ventes</h2>
          </div>
          {byProduct.length === 0 ? (
            <p className="muted padded">Aucune vente sur cette période.</p>
          ) : (
            <ul className="rank">
              {byProduct.slice(0, 8).map(([id, item]) => (
                <li key={id}>
                  <button type="button" onClick={() => openProduct(id)}>
                    <strong>{item.reference}</strong>
                    <span>{item.name}</span>
                    <em>
                      {qty(item.qty)} · {money(item.revenue)}
                    </em>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {sales.length === 0 ? (
        <Empty
          title="Pas encore de vente sur cette période"
          text="Dès qu'une vente est enregistrée, elle apparaît ici avec son montant réel."
        />
      ) : (
        <section className="panel">
          <div className="panel-head">
            <h2>Détail des ventes</h2>
            <span>
              {period === "mois" ? "Mois en cours" : period === "annee" ? "Année en cours" : "Tout l'historique"}
            </span>
          </div>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Article</th>
                  <th>Client</th>
                  <th className="num">Qté</th>
                  <th className="num">Prix</th>
                  <th className="num">CA TTC</th>
                  <th className="num">Marge {MARGIN_MODES.find((item) => item.id === marginMode)?.short}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sales.map((move) => {
                  const product = byId.get(move.productId);
                  const margin = pickMargin(saleMargins(move, saleCost(move, byId), settings), settings?.marginMode);
                  // Consigned pieces count only for the shop's commission, matching the footer total.
                  const ttc = shopMoney(move).ttc;
                  return (
                    <tr key={move.id}>
                      <td>{formatDate(move.date)}</td>
                      <td>
                        <button type="button" className="linkish" onClick={() => product && openProduct(product.id)}>
                          {product ? `${product.reference} · ${product.name}` : "Article archivé"}
                        </button>
                      </td>
                      <td>{move.party || "-"}</td>
                      <td className="num">{qty(move.quantity)}</td>
                      <td className="num">{money(move.unitPrice)}</td>
                      <td className="num">{money(ttc)}</td>
                      <td className="num">{money(margin)}</td>
                      <td className="num">
                        <button type="button" className="text-btn" onClick={() => openReceipt(move.saleId ?? move.id)}>
                          Bon
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {saleDocs.filter((sale) => sale.status !== "voided" && sale.deliveryFeeCents > 0 && sales.some((move) => move.saleId === sale.id)).map((sale) => {
                  const line = deliveryLine(sale, sales.find((move) => move.saleId === sale.id), settings?.marginMode, settings);
                  return (
                    <tr key={`${sale.id}-livraison`}>
                      <td>{formatDate(sale.date)}</td>
                      <td>Livraison</td>
                      <td>{sale.customerName || "-"}</td>
                      <td className="num">{qty(1)}</td>
                      <td className="num">{money(line.entered)}</td>
                      <td className="num">{money(line.ttc)}</td>
                      <td className="num">{money(line.margin)}</td>
                      <td className="num">
                        <button type="button" className="text-btn" onClick={() => openReceipt(sale.id)}>Bon</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>Total</td>
                  <td className="num">{money(totals.ttc)}</td>
                  <td className="num">{money(totals.margin)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
