// @vitest-environment node
import { describe, expect, it } from "vitest";
import { depositorGroups, groupsForRayon } from "@/lib/depositorGroups";
import type { Movement, Party, Product } from "@/lib/types";

const piece = (id: string, reference: string, name: string, category: string, extra: Partial<Product> = {}): Product => ({
  id,
  reference,
  name,
  description: "",
  category,
  purchasePrice: 0,
  salePrice: 100,
  initialStock: 0,
  alertThreshold: 0,
  photo: null,
  notes: "",
  status: "en_stock",
  archived: 0,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  consignment: { partyId: "d1", depositId: "dep1", commissionPercent: 30 },
  ...extra,
});

const sale = (productId: string): Movement => ({
  id: `m-${productId}`,
  productId,
  type: "sortie",
  reason: "vente",
  quantity: 1,
  unitPrice: 100,
  unitPriceCents: 10000,
  unitCost: 0,
  unitCostCents: 0,
  date: "2026-11-20T10:00:00.000Z",
  party: "",
  note: "",
  consignmentCommissionCents: 3000,
  createdAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-20T10:00:00.000Z",
});

const parties = [{ id: "d1", name: "Jeanne", kind: "deposant" }] as unknown as Party[];
const settings = { rayons: ["Meubles", "Vêtements"], categoryRayons: { Robe: "Vêtements" } };
const now = new Date("2026-12-03T12:00:00");

describe("dépôt-vente par rayon", () => {
  const products = [piece("p1", "HAU-001", "Robe", "Robe"), piece("p2", "M245", "Buffet", "Buffet")];
  const groups = depositorGroups(products, [sale("p2")], parties, now);

  it("regroupe les pièces par déposant avec ce qui est à reverser", () => {
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe("Jeanne");
    expect(groups[0].pieces.map((item) => item.product.name)).toEqual(["Robe", "Buffet"]);
    expect(groups[0].dueCents).toBe(7000);
  });

  it("l'onglet Vêtements ne montre que la robe mais garde le dû de tout le déposant", () => {
    const [group] = groupsForRayon(groups, "Vêtements", settings, false);
    expect(group.pieces.map((item) => item.product.name)).toEqual(["Robe"]);
    expect(group.dueCents).toBe(7000);
    expect(group.otherPieces).toBe(1);
    expect(group.otherRayons).toEqual(["Meubles"]);
  });

  it("Tout montre les deux pièces", () => {
    const [group] = groupsForRayon(groups, "tous", settings, false);
    expect(group.pieces).toHaveLength(2);
    expect(group.otherPieces).toBe(0);
    expect(group.otherRayons).toEqual([]);
  });

  it("En cours cache les pièces réglées et le déposant sans pièce visible", () => {
    const paid = depositorGroups(
      [piece("p3", "HAU-002", "Jupe", "Robe", { consignment: { partyId: "d1", depositId: "dep1", paidAt: "2026-11-25" } })],
      [],
      parties,
      now,
    );
    expect(groupsForRayon(paid, "tous", settings, false)).toEqual([]);
    expect(groupsForRayon(paid, "tous", settings, true)).toHaveLength(1);
  });
});
