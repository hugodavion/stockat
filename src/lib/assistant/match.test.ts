import { describe, expect, it } from "vitest";
import { pickKnownProduct, pickOneProduct } from "@/lib/assistant/match";
import type { ProductRow } from "@/lib/types";

const table: ProductRow = {
  id: "p1",
  reference: "TBL-001",
  name: "Table de ferme en chene",
  description: "",
  category: "Table",
  purchasePrice: 100,
  salePrice: 250,
  initialStock: 2,
  alertThreshold: 1,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  entries: 0,
  exits: 0,
  available: 2,
  isAlert: false,
  isOut: false,
  inStockSince: null,
  stockValue: 200,
  saleValue: 0,
  potentialMargin: 300,
};

describe("assistant match", () => {
  it("relie « table » à la table du catalogue", () => {
    const hit = pickKnownProduct("table", [table]);
    expect(hit && !Array.isArray(hit) && hit.id).toBe("p1");
  });

  it("relie « chairs » à une chaise du catalogue", () => {
    const chair: ProductRow = { ...table, id: "p2", reference: "CHS-001", name: "Chaise cannage", category: "Chaise" };
    const hit = pickKnownProduct("chairs", [chair]);
    expect(hit && !Array.isArray(hit) && hit.id).toBe("p2");
  });

  it("ne prend pas une table du catalogue pour un autre meuble", () => {
    expect(pickOneProduct("table basse kharat", [table])).not.toBeNull();
    expect(pickKnownProduct("table basse kharat", [table])).toBeNull();
  });
});
