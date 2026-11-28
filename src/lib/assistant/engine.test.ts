import { describe, expect, it } from "vitest";
import { emptySession, getCreateSheet, handleAssistantTurn, HELP_EXAMPLES, patchCreateSheet } from "@/lib/assistant/engine";
import { emptyAction } from "@/lib/assistant/intent";
import { withSettings } from "@/lib/settings";
import type { InventoryStats, Party, ProductRow } from "@/lib/types";

const stats: InventoryStats = {
  productCount: 1,
  alertCount: 0,
  outCount: 0,
  reservedCount: 0,
  restorationCount: 0,
  piecesInStock: 2,
  stockValue: 200,
  saleValue: 0,
  potentialMargin: 0,
  monthRevenue: 0,
  yearRevenue: 0,
  totalRevenue: 0,
  monthMargin: 0,
  yearMargin: 0,
  totalMargin: 0,
  monthSales: 0,
  months: [],
};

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

const snapshot = {
  rows: [table],
  parties: [] as Party[],
  stats,
  settings: withSettings(),
};

describe("assistant", () => {
  it("propose des exemples quand on demande de l'aide", async () => {
    const reply = await handleAssistantTurn(
      "bonjour",
      emptySession(),
      snapshot,
      { infer: async () => emptyAction({ intent: "help" }) },
    );
    expect(reply.confirmable).toBe(false);
    expect(reply.suggestions).toEqual(HELP_EXAMPLES);
    expect(reply.text).toMatch(/Rien n'est écrit sans votre oui/i);
  });

  it("prépare une vente sans l'écrire", async () => {
    const reply = await handleAssistantTurn(
      "Vendu la table 250 €",
      emptySession(),
      snapshot,
      {
        infer: async () =>
          emptyAction({
            intent: "sale",
            product: "table",
            quantity: 1,
            unitPrice: 250,
          }),
      },
    );
    expect(reply.confirmable).toBe(true);
    expect(reply.pending?.kind).toBe("sale");
    expect(reply.text).toMatch(/SORTIE/);
  });

  it("explique le catalogue vide au lieu de rester muet", async () => {
    const reply = await handleAssistantTurn(
      "Vendu la table 250 €",
      emptySession(),
      { ...snapshot, rows: [], stats: { ...stats, productCount: 0, piecesInStock: 0, stockValue: 0 } },
      {
        infer: async () =>
          emptyAction({
            intent: "sale",
            product: "table",
            quantity: 1,
            unitPrice: 250,
          }),
      },
    );
    expect(reply.confirmable).toBe(false);
    expect(reply.session.draft?.name.toLowerCase()).toMatch(/table/);
    expect(reply.text).toMatch(/fiche article/i);
    expect(reply.text).toMatch(/prix d'achat/i);
  });

  it("comprend une vente hors ligne, sans service", async () => {
    const reply = await handleAssistantTurn("Vendu la table 250 €", emptySession(), snapshot);
    expect(reply.confirmable).toBe(true);
    expect(reply.pending?.kind).toBe("sale");
    if (reply.pending?.kind === "sale") {
      expect(reply.pending.unitPrice).toBe(250);
    }
  });

  it("comprend une vente dite comme à l'atelier", async () => {
    const reply = await handleAssistantTurn("vends la table 250", emptySession(), snapshot);
    expect(reply.confirmable).toBe(true);
    expect(reply.pending?.kind).toBe("sale");
  });

  it("déduit fiche, entrée et fournisseur pour un achat inconnu", async () => {
    const first = await handleAssistantTurn(
      "j'ai acheté une table basse kharat à Mme BUIR",
      emptySession(),
      snapshot,
    );
    expect(first.confirmable).toBe(false);
    expect(first.pending).toBeNull();
    expect(first.session.draft?.name).toBe("Table basse kharat");
    expect(first.session.draft?.party).toMatch(/BUIR/i);
    expect(first.session.draft?.movement).toBe("purchase");
    expect(first.text).toMatch(/fiche article/i);
    expect(first.text).toMatch(/entrée au journal/i);
    expect(first.text).toMatch(/fournisseur/i);
    expect(first.text).not.toMatch(/Table de ferme/i);

    const second = await handleAssistantTurn("achat 80 vente 220", first.session, snapshot);
    expect(second.confirmable).toBe(false);
    expect(second.pending).toBeNull();
    expect(second.text).toMatch(/référence/i);
    expect(second.session.draft?.purchasePrice).toBe(80);
    expect(second.session.draft?.salePrice).toBe(220);

    const third = await handleAssistantTurn("référence KH-01", second.session, snapshot);
    expect(third.confirmable).toBe(true);
    expect(third.pending?.kind).toBe("createProduct");
    if (third.pending?.kind === "createProduct") {
      expect(third.pending.reference).toBe("KH-01");
      expect(third.pending.movement).toBe("purchase");
      expect(third.pending.purchasePrice).toBe(80);
      expect(third.pending.salePrice).toBe(220);
      expect(third.pending.initialStock).toBe(0);
      expect(third.pending.quantity).toBe(1);
      expect(third.pending.party).toMatch(/BUIR/i);
      expect(third.pending.partyKind).toBe("fournisseur");
    }
    expect(third.text).toMatch(/FICHE ARTICLE/i);
    expect(third.text).toMatch(/ENTRÉE/i);

    const cancelled = await handleAssistantTurn("non", third.session, snapshot);
    const sale = await handleAssistantTurn("vends la table 250", cancelled.session, snapshot);
    expect(sale.pending?.kind).toBe("sale");
    if (sale.pending?.kind === "sale") {
      expect(sale.pending.party).toBe("");
    }
  });

  it("comprend une vente et un achat inconnus en anglais", async () => {
    const sold = await handleAssistantTurn("I sold the table 250", emptySession(), snapshot);
    expect(sold.pending?.kind).toBe("sale");

    const bought = await handleAssistantTurn(
      "I bought a coffee table kharat from Mrs BUIR",
      emptySession(),
      snapshot,
    );
    expect(bought.confirmable).toBe(false);
    expect(bought.session.draft?.name.toLowerCase()).toMatch(/coffee table kharat/);
    expect(bought.session.draft?.party).toMatch(/BUIR/i);
    expect(bought.suggestions?.length).toBeGreaterThan(0);

    const priced = await handleAssistantTurn("purchase 80 sale 220", bought.session, snapshot);
    expect(priced.confirmable).toBe(false);
    expect(priced.pending).toBeNull();
    expect(priced.text).toMatch(/référence/i);

    const named = await handleAssistantTurn("reference CT-12", priced.session, snapshot);
    expect(named.confirmable).toBe(true);
    expect(named.pending?.kind).toBe("createProduct");
    if (named.pending?.kind === "createProduct") expect(named.pending.reference).toBe("CT-12");
  });

  it("ouvre une fiche à côté et accepte un patch sans bloquer", async () => {
    const first = await handleAssistantTurn(
      "j'ai acheté une table basse kharat à Mme BUIR",
      emptySession(),
      snapshot,
    );
    const sheet = getCreateSheet(first.session);
    expect(sheet).not.toBeNull();
    expect(sheet?.confirmable).toBe(false);
    expect(sheet?.name).toBe("Table basse kharat");
    expect(sheet?.party).toMatch(/BUIR/i);
    expect(first.text).toMatch(/fiche à côté/i);

    const priced = patchCreateSheet(
      first.session,
      { purchasePrice: 80, salePrice: 220 },
      snapshot,
    );
    expect(priced.replacePending).toBe(false);
    expect(priced.reply).toBeNull();
    expect(priced.session.pending).toBeNull();
    expect(priced.session.draft?.purchasePrice).toBe(80);
    expect(priced.session.draft?.salePrice).toBe(220);

    const duplicate = patchCreateSheet(priced.session, { reference: "TBL-001" }, snapshot);
    expect(duplicate.reply?.confirmable).toBe(false);
    expect(duplicate.session.pending).toBeNull();
    expect(duplicate.reply?.text).toMatch(/déjà utilisée/i);

    const withRef = patchCreateSheet(priced.session, { reference: "KH-01" }, snapshot);
    expect(withRef.replacePending).toBe(false);
    expect(withRef.reply?.confirmable).toBe(true);
    expect(withRef.session.pending?.kind).toBe("createProduct");
    if (withRef.session.pending?.kind === "createProduct") {
      expect(withRef.session.pending.reference).toBe("KH-01");
      expect(withRef.session.pending.purchasePrice).toBe(80);
      expect(withRef.session.pending.salePrice).toBe(220);
      expect(withRef.session.pending.purchaseOrigin).toBe("fiche");
      expect(withRef.session.pending.party).toMatch(/BUIR/i);
    }

    const renamed = patchCreateSheet(
      withRef.session,
      { name: "Table basse kharat noyer" },
      snapshot,
    );
    expect(renamed.replacePending).toBe(true);
    expect(renamed.reply?.confirmable).toBe(true);
    if (renamed.session.pending?.kind === "createProduct") {
      expect(renamed.session.pending.name).toBe("Table basse kharat noyer");
    }

    const cleared = patchCreateSheet(renamed.session, { purchasePrice: null }, snapshot);
    expect(cleared.session.pending).toBeNull();
    expect(cleared.session.draft?.purchasePrice).toBeNull();
    expect(cleared.session.draft?.salePrice).toBe(220);
    expect(cleared.reply?.confirmable).toBe(false);
    expect(getCreateSheet(cleared.session)?.confirmable).toBe(false);
  });

  it("n'enferme pas l'utilisateur sur une ligne en attente", async () => {
    const pending = await handleAssistantTurn("vends la table 250", emptySession(), snapshot);
    expect(pending.pending?.kind).toBe("sale");
    const next = await handleAssistantTurn("Acheté 2 chaises 80 €", pending.session, {
      ...snapshot,
      rows: [
        table,
        { ...table, id: "p2", reference: "CHS-001", name: "Chaise cannage", category: "Chaise" },
      ],
    });
    expect(next.text).toMatch(/n'a pas été enregistrée/);
    expect(next.pending?.kind).toBe("purchase");
  });

  it("propose une création au lieu de bloquer sur un stock inconnu", async () => {
    const reply = await handleAssistantTurn("how many kharat tables left?", emptySession(), snapshot);
    expect(reply.confirmable).toBe(false);
    expect(reply.suggestions?.some((item) => /Ajouter/i.test(item))).toBe(true);
    expect(reply.text).toMatch(/crée/i);
  });

  it("accepte yes et no", async () => {
    const pending = await handleAssistantTurn("sold the table 250", emptySession(), snapshot);
    const no = await handleAssistantTurn("no", pending.session, snapshot);
    expect(no.pending).toBeNull();
    expect(no.text).toMatch(/inchangé/i);
  });
});
