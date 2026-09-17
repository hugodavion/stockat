import type { Movement, Settings } from "@/lib/types";

export function vatRateOf(settings?: Settings | null): number {
  const n = Number(settings?.vatRate);
  return Number.isFinite(n) && n >= 0 ? n : 20;
}

export function splitMoney(amount: number, settings?: Settings | null) {
  const ratePct = vatRateOf(settings);
  const rate = ratePct / 100;
  const entered = Number.isFinite(amount) ? amount : 0;
  const round = (value: number) => Math.round(value * 100) / 100;
  const ttc = round(settings?.pricesAreTtc === 0 ? entered * (1 + rate) : entered);
  const ht = round(rate === 0 ? ttc : ttc / (1 + rate));
  return { ht, vat: round(ttc - ht), ttc, rate: ratePct };
}

export function splitMovementMoney(move: Movement) {
  const ratePct = Number.isFinite(move.vatRate) ? move.vatRate ?? 20 : 20;
  const total = Number.isSafeInteger(move.unitPriceCents)
    ? ((move.unitPriceCents ?? 0) * move.quantity) / 100
    : move.unitPrice * move.quantity;
  return splitMoney(total, {
    id: "main",
    businessName: "",
    ownerName: "",
    address: "",
    phone: "",
    siret: "",
    theme: "terre",
    vatRate: ratePct,
    pricesAreTtc: move.pricesAreTtc === 0 ? 0 : 1,
    exampleLoaded: 0,
    onboarded: 0,
  });
}
