import { describe, expect, it } from "vitest";
import { buildRegister, nextRegisterNumber, numberUnnumberedPurchases } from "@/lib/purchaseRegister";
import { money } from "@/lib/format";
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

describe("achats en lot dans le registre", () => {
  const lot = [
    purchase("a", "2026-11-20T12:00:00.000Z", { registerNumber: 1, lotId: "L1", unitPrice: 300, unitPriceCents: 30000 }),
    purchase("b", "2026-11-20T12:00:00.000Z", { registerNumber: 2, lotId: "L1", unitPrice: 100, unitPriceCents: 10000 }),
    purchase("c", "2026-11-21T12:00:00.000Z", { registerNumber: 3 }),
  ];

  it("mentionne le lot sur chacun de ses objets", () => {
    const entries = buildRegister(lot, [], []);
    for (const entry of entries.slice(0, 2)) {
      expect(entry.description).toContain("Lot du 20/11/2026 : 2 objets, ");
      expect(entry.description).toContain(`${money(400)} au total`);
    }
    expect(entries[2].description).not.toContain("Lot");
  });

  it("ne compte plus un objet annule du lot", () => {
    const entries = buildRegister([{ ...lot[0], voidedAt: "2026-11-22T12:00:00.000Z" }, lot[1]], [], []);
    expect(entries[1].description).toContain(`1 objet, ${money(100)} au total`);
  });
});

describe("depot-vente dans le registre", () => {
  const consigned = (consignment: Record<string, unknown>) =>
    ({ id: "p1", name: "Armoire", category: "Armoire", description: "", consignment }) as never;

  it("numerote un depot a la suite des achats, sans toucher aux anciens numeros", () => {
    const old = [
      purchase("a", "2026-01-01", { registerNumber: 1 }),
      purchase("b", "2026-01-02", { registerNumber: 2 }),
      // Neither a purchase nor a deposit: never numbered.
      purchase("c", "2026-01-03", { reason: "livraison" }),
    ];
    expect(numberUnnumberedPurchases(old)).toEqual([]);
    expect(nextRegisterNumber(old)).toBe(3);
    const deposit = purchase("d", "2026-01-04", { reason: "depot", unitPrice: 0 });
    expect(numberUnnumberedPurchases([...old, deposit]).map((move) => [move.id, move.registerNumber])).toEqual([["d", 3]]);
    expect(nextRegisterNumber([...old, { ...deposit, registerNumber: 3 }])).toBe(4);
  });

  it("mentionne le depot-vente et ses conditions", () => {
    const deposit = purchase("d", "2026-01-04", { reason: "depot", unitPrice: 0, registerNumber: 1 });
    const [percent] = buildRegister([deposit], [consigned({ commissionPercent: 30 })], []);
    expect(percent.description).toContain("Dépôt-vente : commission 30 %");
    expect(percent.total).toBe(0);
    const [net] = buildRegister([deposit], [consigned({ netCents: 20000, netGuaranteed: true })], []);
    expect(net.description).toContain(`Dépôt-vente : net promis ${money(200)} garanti`);
  });
});
