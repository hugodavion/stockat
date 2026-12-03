import { saleRevenue } from "@/lib/stock";
import type { Movement, Reservation, Sale } from "@/lib/types";

const DAY = 86_400_000;

function sameDay(iso: string, now: Date): boolean {
  const date = new Date(iso);
  return (
    date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  );
}

/** Today's sales: number of receipts and amount sold (lines of one receipt count once). */
export function todaySales(movements: Movement[], now = new Date()) {
  const receipts = new Set<string>();
  let amount = 0;
  for (const move of movements) {
    const revenue = saleRevenue(move);
    if (!revenue || !sameDay(move.date, now)) continue;
    amount += revenue;
    receipts.add(move.saleId ?? move.receiptNumber ?? move.id);
  }
  return { count: receipts.size, amount };
}

/** Active reservations ending within `days` days (soonest first), so the shop can call the client. */
export function reservationsEndingSoon(reservations: Reservation[], now = new Date(), days = 3): Reservation[] {
  const limit = now.getTime() + days * DAY;
  return reservations
    .filter((item) => {
      if (item.status !== "active") return false;
      const end = new Date(item.expiresAt).getTime();
      return end >= now.getTime() && end <= limit;
    })
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
}

/** Deliveries still to organise or to carry out, the nearest planned date first. */
export function pendingDeliveries(sales: Sale[]): Sale[] {
  return sales
    .filter((sale) => sale.status === "active" && (sale.deliveryStatus === "a_planifier" || sale.deliveryStatus === "planifiee"))
    .sort((a, b) => (a.deliveryPlannedAt ?? "9999").localeCompare(b.deliveryPlannedAt ?? "9999"));
}
