import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { code128Modules, code128Values, CODE128_PATTERNS, findByCode } from "@/lib/barcode";
import { clientSummary, wishMatches } from "@/lib/clients";
import { db, ensureSettings } from "@/lib/db";
import { formatAge } from "@/lib/format-age";
import { saveMovement } from "@/lib/movements";
import { buildRegister } from "@/lib/purchaseRegister";
import { buildRows, daysSince } from "@/lib/stock";
import { inPeriod } from "@/lib/period";
import type { Movement, Party, Product } from "@/lib/types";

function product(id: string, partial: Partial<Product> = {}): Product {
  return {
    id,
    reference: id.toUpperCase(),
    referenceNormalized: id.toLowerCase(),
    name: `Article ${id}`,
    description: "",
    category: "Autre",
    purchasePrice: 50,
    salePrice: 100,
    initialStock: 1,
    alertThreshold: 0,
    photo: null,
    notes: "",
    status: "en_stock",
    archived: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function move(partial: Partial<Movement>): Movement {
  return {
    id: crypto.randomUUID(),
    productId: "a",
    type: "entree",
    reason: "achat",
    quantity: 1,
    unitPrice: 10,
    date: "2026-01-01T00:00:00.000Z",
    party: "",
    note: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("code-barres", () => {
  it("a 107 motifs Code 128 distincts de 11 modules (13 pour l'arret)", () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((pattern, index) => {
      const width = [...pattern].reduce((sum, digit) => sum + Number(digit), 0);
      expect(width).toBe(index === 106 ? 13 : 11);
    });
  });

  it("calcule la cle de controle", () => {
    // 104 + 48x1 + 42x2 + 42x3 + 17x4 + 18x5 + 19x6 + 35x7 = 879 ; 879 mod 103 = 55.
    const values = code128Values("PJJ123C");
    expect(values[0]).toBe(104);
    expect(values[values.length - 2]).toBe(55);
    expect(values[values.length - 1]).toBe(106);
    expect(code128Modules("PJJ123C")).toHaveLength(10 + 11 * 9 + 13 + 10);
  });

  it("retrouve un article par sa reference scannee, sans tenir compte de la casse", () => {
    expect(findByCode(" tbl-001 ", [{ reference: "TBL-001" }])).toEqual({ reference: "TBL-001" });
    expect(findByCode("TBL-00", [{ reference: "TBL-001" }])).toBeUndefined();
  });
});

describe("age du stock", () => {
  it("repart de la derniere arrivee apres une rupture", () => {
    const p = product("a", { initialStock: 1 });
    const rows = buildRows(
      [p],
      [
        move({ type: "sortie", reason: "vente", date: "2026-02-01T00:00:00.000Z" }),
        move({ type: "entree", reason: "achat", date: "2026-03-10T00:00:00.000Z" }),
      ],
    );
    expect(rows[0].inStockSince).toBe("2026-03-10T00:00:00.000Z");
    expect(daysSince("2026-03-10T00:00:00.000Z", new Date("2026-03-20T12:00:00.000Z"))).toBe(10);
  });

  it("n'a pas d'age quand le stock est vide", () => {
    const rows = buildRows([product("a")], [move({ type: "sortie", reason: "vente" })]);
    expect(rows[0].inStockSince).toBeNull();
  });

  it("affiche une duree lisible", () => {
    expect(formatAge(1)).toBe("1 jour");
    expect(formatAge(200)).toBe("6 mois");
    expect(formatAge(400)).toBe("1 an et 1 mois");
  });
});

describe("clients", () => {
  const client: Party = {
    id: "c1",
    kind: "client",
    name: "Mme Martin",
    phone: "",
    email: "",
    address: "",
    note: "",
    wishes: "buffet chêne\nmiroirs",
    createdAt: "",
    updatedAt: "",
  };

  it("signale un article en stock qui correspond a une envie", () => {
    const rows = buildRows(
      [
        product("b", { name: "Buffet deux corps en chene" }),
        product("m", { name: "Miroir doré" }),
        product("t", { name: "Table" }),
      ],
      [],
    );
    const found = wishMatches([client], rows).map((item) => item.product.id).sort();
    expect(found).toEqual(["b", "m"]);
    expect(wishMatches([{ ...client, notifiedProductIds: ["b", "m"] }], rows)).toHaveLength(0);
  });

  it("totalise les achats d'un client", () => {
    const sales = [
      move({ type: "sortie", reason: "vente", partyId: "c1", unitPrice: 100, saleId: "s1" }),
      move({ type: "sortie", reason: "vente", partyId: "c1", unitPrice: 50, saleId: "s1" }),
      move({ type: "sortie", reason: "vente", partyId: "c1", unitPrice: 30, voidedAt: "2026-01-02" }),
    ];
    const summary = clientSummary(client, sales);
    expect(summary.total).toBe(150);
    expect(summary.visits).toBe(1);
  });

  it("compte le prix paye d'un meuble en depot, pas la commission", () => {
    const sales = [move({ type: "sortie", reason: "vente", partyId: "c1", unitPrice: 250, saleId: "s1", consignmentCommissionCents: 7500 })];
    expect(clientSummary(client, sales).total).toBe(250);
  });
});

describe("registre des achats", () => {
  it("numerote les achats dans l'ordre et garde les annules", () => {
    const entries = buildRegister(
      [
        move({ id: "2", date: "2026-02-01T00:00:00.000Z", party: "M. Durand", paymentMethod: "especes" }),
        move({
          id: "1",
          date: "2026-01-15T00:00:00.000Z",
          party: "Mme Petit",
          sellerId: { documentType: "Carte d'identité", documentNumber: "X123", documentDate: "2020-05-04", documentAuthority: "Préfecture" },
        }),
        move({ id: "3", type: "sortie", reason: "vente" }),
        move({ id: "4", date: "2026-03-01T00:00:00.000Z", voidedAt: "2026-03-02" }),
      ],
      [product("a", { description: "chêne massif" })],
      [],
    );
    expect(entries.map((entry) => entry.movementId)).toEqual(["1", "2", "4"]);
    expect(entries[0]).toMatchObject({ order: 1, sellerIdentity: "Carte d'identité n° X123 du 04/05/2020 par Préfecture" });
    expect(entries[0].description).toContain("chêne massif");
    expect(entries[1]).toMatchObject({ payment: "Espèces", missingIdentity: true });
    expect(entries[2].voided).toBe(true);
  });
});

describe("journal par periode", () => {
  const now = new Date(2026, 10, 15, 12);
  it("filtre ce mois, le mois dernier et une periode libre", () => {
    expect(inPeriod(new Date(2026, 10, 2).toISOString(), "mois", "", "", now)).toBe(true);
    expect(inPeriod(new Date(2026, 9, 31).toISOString(), "mois", "", "", now)).toBe(false);
    expect(inPeriod(new Date(2026, 9, 31).toISOString(), "mois-dernier", "", "", now)).toBe(true);
    expect(inPeriod(new Date(2026, 9, 10).toISOString(), "libre", "2026-10-01", "2026-10-10", now)).toBe(true);
    expect(inPeriod(new Date(2026, 9, 11).toISOString(), "libre", "2026-10-01", "2026-10-10", now)).toBe(false);
  });
});

describe("achat a un particulier", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    await ensureSettings();
    await db.products.bulkAdd([product("a", { initialStock: 2 })]);
  });
  afterAll(async () => {
    await db.delete();
  });

  it("memorise la piece d'identite du vendeur et le paiement", async () => {
    await saveMovement({
      productId: "a",
      type: "entree",
      reason: "achat",
      quantity: 1,
      unitPrice: 30,
      date: "2026-05-01T10:00:00.000Z",
      party: "M. Durand",
      note: "",
      paymentMethod: "especes",
      sellerId: { documentType: "Passeport", documentNumber: "P99", documentDate: "", documentAuthority: "" },
    });
    const supplier = (await db.parties.toArray()).find((item) => item.name === "M. Durand");
    expect(supplier?.identity?.documentNumber).toBe("P99");
    const purchase = (await db.movements.toArray())[0];
    expect(purchase).toMatchObject({ paymentMethod: "especes", sellerId: { documentNumber: "P99" } });
  });
});

describe("age du stock d'une fiche creee apres coup", () => {
  it("remonte au premier mouvement quand il precede la creation de la fiche", () => {
    const p = product("a", { initialStock: 3, createdAt: "2026-06-01T00:00:00.000Z" });
    const rows = buildRows([p], [move({ type: "sortie", reason: "vente", date: "2026-03-01T00:00:00.000Z" })]);
    expect(rows[0].inStockSince).toBe("2026-03-01T00:00:00.000Z");
  });
});
