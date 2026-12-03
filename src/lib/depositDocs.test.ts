// @vitest-environment node
import { describe, expect, it } from "vitest";
import { depositorStatement, depositSlip } from "@/lib/depositDocs";
import { money } from "@/lib/format";
import type { Movement, Party, Product } from "@/lib/types";

const party: Party = { id: "d1", kind: "deposant", name: "Mme Petit", phone: "", email: "", address: "3 rue Haute", note: "", createdAt: "", updatedAt: "" };

const piece = (id: string, name: string, salePrice: number, consignment: Partial<NonNullable<Product["consignment"]>>): Product =>
  ({
    id,
    reference: id.toUpperCase(),
    name,
    salePrice,
    purchasePrice: 0,
    consignment: { partyId: "d1", depositId: "dep1", ...consignment },
  }) as Product;

const bahut = piece("art-1", "Bahut", 250, { commissionPercent: 30, paidAt: "2026-11-28T10:00:00.000Z", paidCents: 17500 });
const buffet = piece("art-2", "Buffet", 400, { netCents: 30000, netGuaranteed: true, endDate: "2027-02-20" });
const other = { ...piece("art-3", "Chaise", 50, { commissionPercent: 20 }), consignment: { partyId: "d2", depositId: "dep2", commissionPercent: 20 } } as Product;

const sold: Movement = {
  id: "s1",
  productId: "art-1",
  type: "sortie",
  reason: "vente",
  quantity: 1,
  unitPrice: 250,
  unitPriceCents: 25000,
  consignmentCommissionCents: 7500,
  date: "2026-11-25T10:00:00.000Z",
  party: "",
  note: "",
  createdAt: "",
} as Movement;

describe("documents du depot-vente", () => {
  it("prepare le bon de depot avec les conditions de chaque meuble", () => {
    const slip = depositSlip("dep1", [bahut, buffet, other], party);
    expect(slip.lines.map((line) => [line.reference, line.name, line.salePrice, line.terms])).toEqual([
      ["ART-1", "Bahut", 250, "commission 30 %"],
      ["ART-2", "Buffet", 400, `net ${money(300)} garanti`],
    ]);
    expect(slip.endDate).toBe("2027-02-20");
    expect(slip.termsText).toContain("commission porte sur le prix réellement payé");
    expect(slip.termsText).toContain("net garanti");
  });

  it("prepare le releve du deposant", () => {
    const statement = depositorStatement("d1", [bahut, buffet, other], [sold]);
    expect(statement.sold).toEqual([
      { name: "Bahut", date: sold.date, priceCents: 25000, commissionCents: 7500, owedCents: 17500, paidAt: "2026-11-28T10:00:00.000Z" },
    ]);
    expect(statement.inStock).toEqual([{ name: "Buffet", salePrice: 400 }]);
    expect(statement.owedCents).toBe(17500);
    expect(statement.paidCents).toBe(17500);
  });
});
