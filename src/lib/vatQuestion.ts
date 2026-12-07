import type { Settings } from "@/lib/types";

/**
 * "Does the shop charge VAT?" asked once (first launch, or a dashboard card for
 * shops already installed). The answer sets the same options as Réglages › Boutique et bon de vente,
 * where it can still be changed.
 */

export type VatAnswer = "franchise" | "normale" | "marge";

export const VAT_ANSWERS: { id: VatAnswer; label: string }[] = [
  { id: "franchise", label: "Non, TVA non applicable (franchise)" },
  { id: "normale", label: "Oui, TVA normale" },
  { id: "marge", label: "Oui, régime de la marge (occasion)" },
];

/** Settings for an answer; the franchise is set exactly as the settings screen does. */
export function vatAnswerSettings(answer: VatAnswer): Partial<Settings> {
  if (answer === "franchise") return { vatExempt: true, vatRate: 0, vatMarginScheme: false, vatAsked: 1 };
  if (answer === "marge") return { vatExempt: false, vatMarginScheme: true, marginMode: "tva-marge", vatAsked: 1 };
  return { vatExempt: false, vatMarginScheme: false, vatAsked: 1 };
}

/** A shop that chose the franchise or the margin scheme has already answered. */
export function needsVatQuestion(
  settings: Pick<Settings, "vatAsked" | "vatExempt" | "vatMarginScheme"> | null | undefined,
): boolean {
  if (!settings) return false;
  return !settings.vatAsked && !settings.vatExempt && !settings.vatMarginScheme;
}
