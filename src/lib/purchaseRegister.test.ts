import { describe, expect, it } from "vitest";
import { buildRegister, nextRegisterNumber, numberUnnumberedPurchases } from "@/lib/purchaseRegister";
import type { Movement } from "@/lib/types";

/** Purchase of one item; only the fields the register needs. */
function purchase(id: string, date: string, extra: Partial<Movement> = {}): Movement {
  return {
    id,
    productId: "p1",
    type: "entree",
    reason: "achat",
    quantity: 1,
    unitPrice: 50,
    date,
    party: "M. Durand",
    note: "",
    createdAt: date,
    ...extra,
  } as Movement;
}

describe("numeros du registre des achats", () => {
  it("donne le numero suivant, annulations comprises", () => {
    expect(nextRegisterNumber([])).toBe(1);
    expect(
      nextRegisterNumber([
        purchase("a", "2026-01-01", { registerNumber: 4 }),
        purchase("b", "2026-01-02", { registerNumber: 7, voidedAt: "2026-01-03" }),
        { ...purchase("c", "2026-01-03"), type: "sortie", reason: "vente", registerNumber: 99 } as Movement,
      ]),
    ).toBe(8);
  });

  it("garde le numero d'un achat saisi plus tard avec une date passee", () => {
    const movements = [
      purchase("a", "2026-03-01T10:00:00Z", { registerNumber: 1 }),
      purchase("b", "2026-03-05T10:00:00Z", { registerNumber: 2 }),
      // Recorded after the others, dated earlier: it gets number 3, the others keep theirs.
      purchase("c", "2026-02-15T10:00:00Z", { registerNumber: 3 }),
    ];
    const register = buildRegister(movements, [], []);
    expect(register.map((entry) => [entry.movementId, entry.order])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
  });

  it("numerote les anciens achats dans l'ordre chronologique, apres les numeros existants", () => {
    const movements = [
      purchase("old2", "2025-05-01T10:00:00Z"),
      purchase("numbered", "2025-06-01T10:00:00Z", { registerNumber: 1 }),
      purchase("old1", "2025-04-01T10:00:00Z"),
    ];
    numberUnnumberedPurchases(movements);
    expect(movements.map((move) => [move.id, move.registerNumber])).toEqual([
      ["old2", 3],
      ["numbered", 1],
      ["old1", 2],
    ]);
  });
});
