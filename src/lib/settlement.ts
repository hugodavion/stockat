import { withSettings } from "@/lib/settings";
import type { Movement, Sale } from "@/lib/types";
import { splitMoney } from "@/lib/vat";

export function settlementOf(dueCents: number, depositCents = 0) {
  const due = Math.round(dueCents);
  const deposit = Math.max(0, Math.round(depositCents));
  return { dueCents: due, depositCents: deposit, balanceCents: due - deposit };
}

export function deliveryOf(
  sale: Pick<Sale, "deliveryFeeCents" | "status">,
  sample?: Pick<Movement, "vatRate" | "pricesAreTtc">,
) {
  if (sale.status === "voided" || !sale.deliveryFeeCents) {
    return { entered: 0, ht: 0, vat: 0, ttc: 0 };
  }
  const parts = splitMoney(
    sale.deliveryFeeCents / 100,
    withSettings({
      vatRate: Number.isFinite(sample?.vatRate) ? sample?.vatRate ?? 20 : 20,
      pricesAreTtc: sample?.pricesAreTtc === 0 ? 0 : 1,
    }),
  );
  return { entered: sale.deliveryFeeCents / 100, ...parts };
}
