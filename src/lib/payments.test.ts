import { describe, expect, it } from "vitest";
import { money } from "@/lib/format";
import { bookShares, mainMethod, paymentsText, resolvePayments, validStoredPayments } from "@/lib/payments";
import type { SalePayment } from "@/lib/types";

const split: SalePayment[] = [
  { method: "especes", amountCents: 20_000 },
  { method: "carte", amountCents: 30_000 },
];

describe("paiement avec plusieurs moyens", () => {
  it("donne le reste à la dernière part", () => {
    expect(resolvePayments([{ method: "especes", amountCents: 20_000 }, { method: "carte" }], 50_000)).toEqual(split);
  });

  it("refuse une répartition impossible", () => {
    expect(() => resolvePayments([{ method: "especes", amountCents: 100 }, { method: "carte" }], 0)).toThrow("rien à encaisser");
    expect(() => resolvePayments([{ method: "especes" }], 500)).toThrow("de 2 à 10");
    expect(() => resolvePayments(Array.from({ length: 11 }, () => ({ method: "especes" as const, amountCents: 1 })), 500)).toThrow("de 2 à 10");
    expect(() => resolvePayments([{ method: "non_renseigne", amountCents: 100 }, { method: "carte" }], 500)).toThrow("moyen de chaque");
    expect(() => resolvePayments([{ method: "bitcoin" as never, amountCents: 100 }, { method: "carte" }], 500)).toThrow("moyen de chaque");
    expect(() => resolvePayments([{ method: "especes", amountCents: 0 }, { method: "carte" }], 500)).toThrow("supérieur à zéro");
    expect(() => resolvePayments([{ method: "especes", amountCents: 12.5 }, { method: "carte" }], 500)).toThrow("supérieur à zéro");
    expect(() => resolvePayments([{ method: "especes", amountCents: 500 }, { method: "carte" }], 500)).toThrow("dépassent");
  });

  it("nettoie les références", () => {
    const parts = resolvePayments(
      [
        { method: "cheque", amountCents: 100, reference: " 123 " },
        { method: "carte", reference: "" },
      ],
      500,
    );
    expect(parts).toEqual([
      { method: "cheque", amountCents: 100, reference: "123" },
      { method: "carte", amountCents: 400 },
    ]);
  });

  it("retient le moyen du plus gros montant", () => {
    expect(mainMethod(split)).toBe("carte");
    expect(mainMethod([{ method: "cheque", amountCents: 100 }, { method: "especes", amountCents: 100 }])).toBe("cheque");
  });

  it("écrit le détail des paiements", () => {
    expect(paymentsText(split)).toBe(`Espèces ${money(200)} · Carte bancaire ${money(300)}`);
    expect(paymentsText([{ method: "cheque", amountCents: 100, reference: "123" }, split[1]], " + ")).toBe(
      `Chèque ${money(1)} (123) + Carte bancaire ${money(300)}`,
    );
  });

  it("répartit une somme au prorata sans perdre un centime", () => {
    expect(bookShares(50_000, split)).toEqual([20_000, 30_000]);
    expect(bookShares(4_500, split)).toEqual([1_800, 2_700]);
    const thirds = [1, 2, 3].map(() => ({ method: "especes" as const, amountCents: 100 }));
    expect(bookShares(333, thirds).reduce((a, b) => a + b, 0)).toBe(333);
    expect(bookShares(-50_000, split)).toEqual([-20_000, -30_000]);
  });

  it("valide une liste lue dans une sauvegarde", () => {
    expect(validStoredPayments(undefined)).toBe(true);
    expect(validStoredPayments(split)).toBe(true);
    expect(validStoredPayments([split[0]])).toBe(false);
    expect(validStoredPayments([{ ...split[0], amountCents: 0 }, split[1]])).toBe(false);
    expect(validStoredPayments([{ ...split[0], method: "non_renseigne" }, split[1]])).toBe(false);
    expect(validStoredPayments(Array.from({ length: 11 }, () => split[0]))).toBe(false);
    expect(validStoredPayments("x")).toBe(false);
  });
});
