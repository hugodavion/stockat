import { describe, expect, it } from "vitest";
import { pendingDeliveries, reservationsEndingSoon, todaySales } from "@/lib/dashboard";
import type { Movement, Reservation, Sale } from "@/lib/types";

const now = new Date(2026, 11, 3, 15, 0);

function sale(partial: Partial<Movement>): Movement {
  return {
    id: crypto.randomUUID(),
    productId: "p1",
    type: "sortie",
    reason: "vente",
    quantity: 1,
    unitPrice: 100,
    date: new Date(2026, 11, 3, 10).toISOString(),
    party: "",
    note: "",
    createdAt: "",
    ...partial,
  };
}

describe("tableau de bord du jour", () => {
  it("compte les ventes du jour par bon, sans les annulees ni la veille", () => {
    const figures = todaySales(
      [
        sale({ saleId: "s1", unitPrice: 100 }),
        sale({ saleId: "s1", unitPrice: 50 }),
        sale({ saleId: "s2", unitPrice: 30 }),
        sale({ saleId: "s3", unitPrice: 999, voidedAt: "x" }),
        sale({ saleId: "s4", date: new Date(2026, 11, 2, 18).toISOString() }),
        sale({ type: "entree", reason: "achat" }),
      ],
      now,
    );
    expect(figures).toEqual({ count: 2, amount: 180 });
  });

  it("signale les reservations qui finissent dans les 3 jours", () => {
    const base = { productId: "p1", partyId: "c1", quantity: 1, reservedAt: "", depositCents: 0, depositPaymentMethod: "non_renseigne", depositReference: "", note: "", createdAt: "", updatedAt: "" } as const;
    const list = reservationsEndingSoon(
      [
        { ...base, id: "late", status: "active", expiresAt: new Date(2026, 11, 10).toISOString() },
        { ...base, id: "soon", status: "active", expiresAt: new Date(2026, 11, 5).toISOString() },
        { ...base, id: "past", status: "active", expiresAt: new Date(2026, 11, 1).toISOString() },
        { ...base, id: "done", status: "converted", expiresAt: new Date(2026, 11, 4).toISOString() },
      ] as Reservation[],
      now,
    );
    expect(list.map((item) => item.id)).toEqual(["soon"]);
  });

  it("liste les livraisons a organiser ou a faire", () => {
    const base = { status: "active", deliveryPlannedAt: undefined } as Partial<Sale>;
    const list = pendingDeliveries([
      { ...base, id: "a", deliveryStatus: "planifiee", deliveryPlannedAt: "2026-12-08" },
      { ...base, id: "b", deliveryStatus: "a_planifier" },
      { ...base, id: "c", deliveryStatus: "livree" },
      { ...base, id: "d", deliveryStatus: "planifiee", deliveryPlannedAt: "2026-12-04" },
      { ...base, id: "e", deliveryStatus: "planifiee", status: "voided" },
    ] as Sale[]);
    expect(list.map((item) => item.id)).toEqual(["d", "a", "b"]);
  });
});
