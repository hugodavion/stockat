import { paidTtcCents } from "@/lib/consignment";
import { withSettings } from "@/lib/settings";
import type { Movement, Sale, Settings } from "@/lib/types";
import { splitMoney } from "@/lib/vat";

export function settlementOf(dueCents: number, depositCents = 0) {
  const due = Math.round(dueCents);
  const deposit = Math.max(0, Math.round(depositCents));
  return { dueCents: due, depositCents: deposit, balanceCents: due - deposit };
}

export function deliveryOf(
  sale: Pick<Sale, "deliveryFeeCents" | "status" | "deliveryVatRate">,
  sample?: Pick<Movement, "vatRate" | "pricesAreTtc">,
  settings?: Pick<Settings, "vatExempt"> | null,
) {
  if (sale.status === "voided" || !sale.deliveryFeeCents) {
    return { entered: 0, ht: 0, vat: 0, ttc: 0 };
  }
  const parts = splitMoney(
    sale.deliveryFeeCents / 100,
    withSettings({
      // Franchise overrides delivery VAT; otherwise keep the rate frozen on the sale.
      vatRate: settings?.vatExempt
        ? 0
        : Number.isFinite(sale.deliveryVatRate)
          ? sale.deliveryVatRate!
          : Number.isFinite(sample?.vatRate)
            ? sample?.vatRate ?? 20
            : 20,
      pricesAreTtc: sample?.pricesAreTtc === 0 ? 0 : 1,
    }),
  );
  return { entered: sale.deliveryFeeCents / 100, ...parts };
}

/**
 * What the customer pays at the counter for a sale, in cents: every line at its
 * frozen TTC price (consigned lines included), plus the delivery, minus the
 * reservation deposit. The parts of a sale paid with several methods add up
 * to this amount. A voided sale keeps the amount it had when it was made.
 */
export function saleDueCents(
  sale: Pick<Sale, "deliveryFeeCents" | "deliveryVatRate" | "depositCents">,
  lines: Movement[],
): number {
  const goodsCents = lines.reduce((sum, line) => sum + paidTtcCents(line), 0);
  // The first line tells whether the delivery fee was typed HT, as on the receipt.
  const deliveryCents = Math.round(deliveryOf({ ...sale, status: "active" }, lines[0]).ttc * 100);
  return goodsCents + deliveryCents - (sale.depositCents ?? 0);
}
