// @vitest-environment node
import { describe, expect, it } from "vitest";
import { splitTotal, splitUnitPrices } from "@/lib/lots";

describe("repartition du prix d'un lot", () => {
  it("reparti selon les prix prevus", () => {
    expect(splitTotal(60000, [30000, 10000, 20000])).toEqual([30000, 10000, 20000]);
    expect(splitTotal(10000, [1, 1, 1])).toEqual([3334, 3333, 3333]);
  });

  it("reparti a parts egales sans prix prevus", () => {
    expect(splitTotal(1000, [0, 0, 0, 0])).toEqual([250, 250, 250, 250]);
  });

  it("accepte un lot gratuit", () => {
    expect(splitTotal(0, [5, 5])).toEqual([0, 0]);
    expect(() => splitTotal(-1, [1])).toThrow("Le prix total doit être positif ou nul.");
  });

  it("reporte l'ecart sur une ligne de quantite 1", () => {
    const lines = [{ weightCents: 1000, quantity: 3 }, { weightCents: 1000, quantity: 1 }];
    const result = splitUnitPrices(10001, lines);
    expect(result.gapCents).toBe(0);
    expect(result.unitCents[0] * 3 + result.unitCents[1]).toBe(10001);
    expect(result.unitCents).toEqual([2500, 2501]);
  });

  it("signale un ecart impossible a placer", () => {
    expect(splitUnitPrices(1000, [{ weightCents: 100, quantity: 3 }])).toEqual({ unitCents: [333], gapCents: 1 });
  });

  it("donne au moins un centime a chaque article vendu", () => {
    const lines = [{ weightCents: 10000, quantity: 1 }, { weightCents: 0, quantity: 2 }];
    expect(splitUnitPrices(10000, lines, 1)).toEqual({ unitCents: [9998, 1], gapCents: 0 });
    // Without the minimum, a purchase may hold a free object.
    expect(splitUnitPrices(10000, lines).unitCents).toEqual([10000, 0]);
    // Must never drop a line back to 0 when adjusting the rounding gap.
    const floorCase = splitUnitPrices(99, [{ weightCents: 0, quantity: 1 }, { weightCents: 10000, quantity: 3 }], 1);
    expect(floorCase.unitCents[0]).toBeGreaterThanOrEqual(1);
  });
});
