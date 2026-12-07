"use client";

import { useState } from "react";
import Link from "next/link";
import { Button, Empty } from "@/components/ui";
import { useInventoryContext } from "@/components/InventoryProvider";
import { useInventory } from "@/hooks/useInventory";
import { VatQuestion } from "@/components/VatQuestion";
import { needsVatQuestion } from "@/lib/vatQuestion";
import { REASON_LABEL, TYPE_LABEL } from "@/lib/categories";
import { formatDate, formatDateLong, isSameMonth, isSameYear, money, qty, nowIso } from "@/lib/format";
import { deliveryOf } from "@/lib/settlement";
import { daysSince, DEFAULT_DORMANT_DAYS, saleCost } from "@/lib/stock";
import { formatAge } from "@/lib/format-age";
import { wishMatches } from "@/lib/clients";
import { pendingDeliveries, reservationsEndingSoon, todaySales } from "@/lib/dashboard";
import { bumpInventory, db } from "@/lib/db";
import { MARGIN_MODES, marginLabel, marginModeOf, pickMargin, revenueParts } from "@/lib/margin";

export function DashboardView() {
  const { stats, alerts, recent, rows, products, movements, sales: saleDocs, settings, parties, reservations, ready } = useInventory();
  const dormantDays = settings?.dormantDays ?? DEFAULT_DORMANT_DAYS;
  // "Je verrai plus tard" hides the VAT question until the next start.
  const [vatLater, setVatLater] = useState(false);
  const dormant = rows
    .filter((row) => (daysSince(row.inStockSince) ?? 0) >= dormantDays)
    .sort((a, b) => (a.inStockSince ?? "").localeCompare(b.inStockSince ?? ""));
  const matches = wishMatches(parties, rows);

  async function markNotified(partyId: string, productId: string) {
    const party = parties.find((item) => item.id === partyId);
    if (!party) return;
    await db.parties.update(partyId, {
      notifiedProductIds: [...(party.notifiedProductIds ?? []), productId],
      updatedAt: nowIso(),
    });
    bumpInventory();
  }
  const marginMode = marginModeOf(settings);
  const { openMovement, openProduct, openReceipt } = useInventoryContext();
  const today = todaySales(movements);
  const endingReservations = reservationsEndingSoon(reservations);
  const deliveries = pendingDeliveries(saleDocs);
  const todoCount = (matches.length ? 1 : 0) + endingReservations.length + deliveries.length;
  const maxRevenue = Math.max(...stats.months.map((item) => item.revenue), 1);
  const sales = movements.filter(
    (move) => !move.voidedAt && move.type === "sortie" && move.reason === "vente",
  );
  const byId = new Map(products.map((item) => [item.id, item]));
  const sumPeriod = (predicate: (date: string) => boolean) =>
    sales.filter((move) => predicate(move.date)).reduce(
      (sum, move) => {
        // Consigned pieces count for their commission; HT + VAT adds up to TTC (as on the CA page).
        const parts = revenueParts(move, saleCost(move, byId), settings);
        return { ht: sum.ht + parts.ht, vat: sum.vat + parts.vat, ttc: sum.ttc + parts.ttc };
      },
      { ht: 0, vat: 0, ttc: 0 },
    );
  const deliveryPeriod = (predicate: (date: string) => boolean) =>
    saleDocs.reduce(
      (sum, sale) => {
        if (sale.status === "voided" || !predicate(sale.date)) return sum;
        const sample = sales.find((move) => move.saleId === sale.id && !move.voidedAt);
        const part = deliveryOf(sale, sample, settings);
        return { ht: sum.ht + part.ht, vat: sum.vat + part.vat, ttc: sum.ttc + part.ttc };
      },
      { ht: 0, vat: 0, ttc: 0 },
    );
  const combine = (goods: { ht: number; vat: number; ttc: number }, extra: { ht: number; vat: number; ttc: number }) => ({
    ht: goods.ht + extra.ht,
    vat: goods.vat + extra.vat,
    ttc: goods.ttc + extra.ttc,
  });
  const month = combine(sumPeriod((date) => isSameMonth(date)), deliveryPeriod((date) => isSameMonth(date)));
  const year = combine(sumPeriod((date) => isSameYear(date)), deliveryPeriod((date) => isSameYear(date)));

  if (!ready) return <div className="page-loading">Chargement…</div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{formatDateLong()}</p>
          <h1>{settings?.businessName || "Tableau de bord"}</h1>
        </div>
        <div className="page-actions">
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
          <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
            Vendre
          </Button>
        </div>
      </header>

      {rows.length === 0 ? (
        <Empty
          title="Votre catalogue est vide"
          text="Nouvel article pour créer la fiche. Achat ensuite, quand l'article est déjà au catalogue."
          action={
            <div className="page-actions">
              <Button onClick={() => openProduct()}>Nouvel article</Button>
              <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
                Achat
              </Button>
            </div>
          }
        />
      ) : (
        <>
      {needsVatQuestion(settings) && !vatLater ? (
        <VatQuestion onAnswered={() => undefined} onLater={() => setVatLater(true)} />
      ) : null}
      <section className="panel today-panel">
        <div className="panel-head">
          <h2>Aujourd&apos;hui</h2>
        </div>
        <div className="today-grid">
          <div className="today-sales">
            <span>Ventes du jour</span>
            <strong>{money(today.amount)}</strong>
            <em>
              {today.count === 0 ? "Aucune vente pour l'instant" : `${today.count} bon${today.count > 1 ? "s" : ""} de vente`}
            </em>
          </div>
          <div className="today-todo">
            <span>À faire</span>
            {todoCount === 0 ? (
              <p className="muted">Rien d&apos;urgent. Bonne journée !</p>
            ) : (
              <ul>
                {matches.length ? (
                  <li>
                    <a href="#clients-a-prevenir">
                      Prévenir {matches.length} client{matches.length > 1 ? "s" : ""} : un article qu&apos;ils cherchent est arrivé
                    </a>
                  </li>
                ) : null}
                {endingReservations.map((item) => {
                  const product = byId.get(item.productId);
                  const client = parties.find((party) => party.id === item.partyId);
                  return (
                    <li key={item.id}>
                      <Link href="/reservations">
                        Réservation de {client?.name ?? "client"} ({product?.name ?? "article"}) : se termine le{" "}
                        {formatDate(item.expiresAt)}
                      </Link>
                    </li>
                  );
                })}
                {deliveries.slice(0, 5).map((sale) => (
                  <li key={sale.id}>
                    <button type="button" className="linkish" onClick={() => openReceipt(sale.id)}>
                      Livraison {sale.deliveryStatus === "a_planifier" ? "à organiser" : `prévue le ${formatDate(sale.deliveryPlannedAt ?? sale.date)}`}{" "}
                      pour {sale.customerName || "un client"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <div className="status-strip">
        <Link href="/articles?statut=en_stock">
          <span>En stock</span>
          <strong>{qty(rows.filter((row) => row.status === "en_stock").length)}</strong>
        </Link>
        <Link href="/articles?statut=reserve">
          <span>Réservés</span>
          <strong>{qty(stats.reservedCount)}</strong>
        </Link>
        <Link href="/articles?statut=restauration">
          <span>En restauration</span>
          <strong>{qty(stats.restorationCount)}</strong>
        </Link>
        <Link href="/articles?alerte=1">
          <span>Stock bas</span>
          <strong>{qty(stats.alertCount)}</strong>
        </Link>
      </div>

      <section className="stat-grid">
        <article className="stat-card">
          <span>Chiffre d'affaires du mois</span>
          <strong>{money(month.ttc)}</strong>
          <em>
            {stats.monthSales} vente{stats.monthSales > 1 ? "s" : ""} · HT {money(month.ht)}
          </em>
        </article>
        {settings?.hidePurchasePrices ? null : (
          <article className="stat-card">
            <span>{marginLabel(marginMode)} du mois</span>
            <strong>{money(stats.monthMargin)}</strong>
            {stats.margins ? (
              <em>
                {MARGIN_MODES.filter((item) => item.id !== marginMode)
                  .map((item) => `${item.short} ${money(pickMargin(stats.margins!.month, item.id))}`)
                  .join(" · ")}
              </em>
            ) : null}
          </article>
        )}
        <article className="stat-card">
          <span>CA de l'année</span>
          <strong>{money(year.ttc)}</strong>
          <em>
            HT {money(year.ht)} · TVA {money(year.vat)}
          </em>
        </article>
        <Link href="/articles" className="stat-card stat-card-link">
          <span>Valeur du stock</span>
          <strong>{money(stats.saleValue)}</strong>
          <em>
            au prix de vente{settings?.pricesAreTtc === 0 ? " (HT)" : ""}
            {settings?.hidePurchasePrices ? "" : ` · achat ${money(stats.stockValue)}`}
          </em>
          <em>
            {settings?.hidePurchasePrices ? "" : `Marge potentielle ${money(stats.potentialMargin)} · `}
            {qty(stats.piecesInStock)} pièce{stats.piecesInStock > 1 ? "s" : ""}
          </em>
        </Link>
      </section>

      {matches.length || dormant.length ? (
        <div className="dash-split">
          {matches.length ? (
            <section className="panel panel-alert" id="clients-a-prevenir">
              <div className="panel-head">
                <h2>Clients à prévenir</h2>
                <span>
                  {matches.length} article{matches.length > 1 ? "s" : ""} correspond{matches.length > 1 ? "ent" : ""} à
                  leurs recherches
                </span>
              </div>
              <ul className="wish-list">
                {matches.slice(0, 8).map((match) => (
                  <li key={`${match.party.id}-${match.product.id}`}>
                    <span>
                      <strong>{match.party.name}</strong>
                      {match.party.phone ? <small> · {match.party.phone}</small> : null}
                      <br />
                      <small>
                        cherche « {match.wish} » →{" "}
                        <button type="button" className="linkish" onClick={() => openProduct(match.product.id)}>
                          {match.product.reference} · {match.product.name}
                        </button>
                      </small>
                    </span>
                    <Button type="button" variant="secondary" onClick={() => void markNotified(match.party.id, match.product.id)}>
                      Prévenu
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {dormant.length ? (
            <section className="panel">
              <div className="panel-head">
                <h2>En stock depuis longtemps</h2>
                <Link href="/articles?dormants=1">
                  {dormant.length} pièce{dormant.length > 1 ? "s" : ""} depuis plus de {formatAge(dormantDays)}
                </Link>
              </div>
              <ul className="alert-list">
                {dormant.slice(0, 6).map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => openProduct(item.id)}>
                      <span>
                        <strong>{item.reference}</strong>
                        {item.name}
                      </span>
                      <em>
                        {formatAge(daysSince(item.inStockSince))} · {money(item.salePrice)}
                      </em>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      <div className="dash-split">
        <section className="panel">
          <div className="panel-head">
            <h2>CA sur 12 mois</h2>
            <Link href="/ca">Voir le détail</Link>
          </div>
          <ul className="bars">
            {stats.months.map((item) => (
              <li key={item.key}>
                <span className="bar-label">{item.label}</span>
                <span className="bar-track">
                  <span
                    className="bar-fill"
                    style={{ width: `${Math.max((item.revenue / maxRevenue) * 100, item.revenue ? 4 : 0)}%` }}
                  />
                </span>
                <span className="bar-value">{money(item.revenue)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className={`panel ${stats.alertCount ? "panel-alert" : ""}`}>
          <div className="panel-head">
            <h2>Alertes stock</h2>
            <span>
              {stats.alertCount === 0
                ? "Aucun stock bas"
                : `${stats.alertCount} article${stats.alertCount > 1 ? "s" : ""} sous le seuil`}
            </span>
          </div>
          {alerts.length === 0 ? (
            <p className="muted padded">Tout le stock est au-dessus des seuils d'alerte.</p>
          ) : (
            <ul className="alert-list">
              {alerts.map((item) => (
                <li key={item.id}>
                  <button type="button" onClick={() => openProduct(item.id)}>
                    <span>
                      <strong>{item.reference}</strong>
                      {item.name}
                    </span>
                    <em>
                      {qty(item.available)} / seuil {qty(item.alertThreshold)}
                    </em>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Derniers mouvements</h2>
          <Link href="/mouvements">Journal complet</Link>
        </div>
        {recent.length === 0 ? (
          <p className="muted padded">Aucun mouvement pour le moment. Enregistrez un achat ou une vente.</p>
        ) : (
          <div className="table-wrap"><table className="ledger">
            <thead>
              <tr>
                <th>Date</th>
                <th>Article</th>
                <th>Type</th>
                <th>Qté</th>
                <th>Montant</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((move) => {
                const product = byId.get(move.productId);
                return (
                  <tr key={move.id} className={move.voidedAt ? "is-voided" : undefined}>
                    <td>{formatDate(move.date)}</td>
                    <td>
                      <button type="button" className="linkish" onClick={() => product && openProduct(product.id)}>
                        {product ? `${product.reference} · ${product.name}` : "Article archivé"}
                      </button>
                    </td>
                    <td>
                      <span className={`pill ${move.type}`}>
                        {move.voidedAt ? "Annulé" : `${TYPE_LABEL[move.type]} · ${REASON_LABEL[move.reason]}`}
                      </span>
                    </td>
                    <td>
                      {move.type === "entree" ? "+" : "-"}
                      {qty(move.quantity)}
                    </td>
                    <td>
                      {settings?.hidePurchasePrices && move.type === "entree"
                        ? "—"
                        : money(move.unitPrice * move.quantity)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
