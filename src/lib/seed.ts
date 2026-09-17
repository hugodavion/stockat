import { bumpInventory, db } from "@/lib/db";
import { newId, nowIso } from "@/lib/format";
import { formatReceiptNumber } from "@/lib/receipts";
import { withSettings } from "@/lib/settings";
import type { Movement, Party, Product } from "@/lib/types";

function daysAgo(days: number, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export async function loadExample() {
  const count = await db.products.count();
  if (count > 0) return;

  const stamp = nowIso();
  const products: Product[] = [
    {
      id: "ex-tbl-001",
      reference: "TBL-001",
      name: "Table de ferme en chene",
      description: "Plateau massif, pieds tournes, restauration complete.",
      category: "Table",
      purchasePrice: 280,
      salePrice: 890,
      initialStock: 1,
      alertThreshold: 0,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-chs-014",
      reference: "CHS-014",
      name: "Chaise cannage",
      description: "Lot de chaises anciennes, cannage refait.",
      category: "Chaise",
      purchasePrice: 45,
      salePrice: 140,
      initialStock: 8,
      alertThreshold: 2,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-bff-007",
      reference: "BFF-007",
      name: "Buffet deux corps",
      description: "Buffet parisien, patine d'origine.",
      category: "Buffet",
      purchasePrice: 420,
      salePrice: 1250,
      initialStock: 1,
      alertThreshold: 0,
      photo: null,
      notes: "En cours de restauration du vernis.",
      status: "restauration",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-mir-003",
      reference: "MIR-003",
      name: "Miroir dore ancien",
      description: "Cadre bois dore, glace au mercure.",
      category: "Miroir",
      purchasePrice: 90,
      salePrice: 320,
      initialStock: 2,
      alertThreshold: 2,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-cmd-002",
      reference: "CMD-002",
      name: "Commode Louis-Philippe",
      description: "Marbre d'origine, bronzes d'ameublement.",
      category: "Commode",
      purchasePrice: 350,
      salePrice: 980,
      initialStock: 1,
      alertThreshold: 0,
      photo: null,
      notes: "",
      status: "vendu",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-lmp-011",
      reference: "LMP-011",
      name: "Lampe opaline",
      description: "Pied laiton, globe opaline blanche.",
      category: "Luminaire",
      purchasePrice: 35,
      salePrice: 120,
      initialStock: 4,
      alertThreshold: 2,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-can-004",
      reference: "CAN-004",
      name: "Canape velours",
      description: "Velours amande, structure revisitee.",
      category: "Canapé",
      purchasePrice: 220,
      salePrice: 790,
      initialStock: 1,
      alertThreshold: 0,
      photo: null,
      notes: "Reserve pour Mme Martin, a confirmer samedi.",
      status: "reserve",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-tab-009",
      reference: "TAB-009",
      name: "Tabouret d'atelier",
      description: "Bois brut, hauteur d'etabli.",
      category: "Autre",
      purchasePrice: 18,
      salePrice: 65,
      initialStock: 10,
      alertThreshold: 3,
      photo: null,
      notes: "",
      status: "en_stock",
      archived: 0,
      createdAt: stamp,
      updatedAt: stamp,
    },
  ];

  const parties: Party[] = [
    {
      id: "ex-p-martin",
      kind: "client",
      name: "Mme Martin",
      phone: "06 12 34 56 78",
      email: "",
      address: "Senlis",
      note: "",
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-p-lefevre",
      kind: "client",
      name: "M. Lefevre",
      phone: "",
      email: "",
      address: "",
      note: "",
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-p-senlis",
      kind: "fournisseur",
      name: "Brocante de Senlis",
      phone: "",
      email: "",
      address: "Senlis",
      note: "Bonne source de chaises.",
      createdAt: stamp,
      updatedAt: stamp,
    },
    {
      id: "ex-p-beauvais",
      kind: "fournisseur",
      name: "Depot-vente Beauvais",
      phone: "",
      email: "",
      address: "",
      note: "",
      createdAt: stamp,
      updatedAt: stamp,
    },
  ];

  const movements: Movement[] = [
    {
      id: newId(),
      productId: "ex-chs-014",
      type: "entree",
      reason: "achat",
      quantity: 4,
      unitPrice: 45,
      date: daysAgo(40, 11),
      party: "Brocante de Senlis",
      partyId: "ex-p-senlis",
      note: "Lot de 4 chaises",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-chs-014",
      type: "sortie",
      reason: "vente",
      quantity: 2,
      unitPrice: 140,
      date: daysAgo(18, 16),
      party: "Mme Martin",
      partyId: "ex-p-martin",
      note: "",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-chs-014",
      type: "sortie",
      reason: "vente",
      quantity: 4,
      unitPrice: 130,
      date: daysAgo(6, 15),
      party: "M. Lefevre",
      partyId: "ex-p-lefevre",
      note: "Petit geste commercial",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-tbl-001",
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 890,
      date: daysAgo(12, 14),
      party: "Famille Rossi",
      note: "Livraison comprise",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-tbl-001",
      type: "entree",
      reason: "achat",
      quantity: 1,
      unitPrice: 260,
      date: daysAgo(4, 10),
      party: "Depot-vente Beauvais",
      partyId: "ex-p-beauvais",
      note: "A restaurer legerement",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-mir-003",
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 320,
      date: daysAgo(9, 11),
      party: "Mme Cohen",
      note: "",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-lmp-011",
      type: "sortie",
      reason: "vente",
      quantity: 2,
      unitPrice: 120,
      date: daysAgo(21, 17),
      party: "Deco & Co",
      note: "Vente a un decorateur",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-lmp-011",
      type: "entree",
      reason: "livraison",
      quantity: 2,
      unitPrice: 35,
      date: daysAgo(3, 9),
      party: "Vide-grenier Creil",
      note: "",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-tab-009",
      type: "sortie",
      reason: "vente",
      quantity: 3,
      unitPrice: 65,
      date: daysAgo(2, 12),
      party: "Atelier Nour",
      note: "",
      createdAt: stamp,
    },
    {
      id: newId(),
      productId: "ex-cmd-002",
      type: "sortie",
      reason: "vente",
      quantity: 1,
      unitPrice: 950,
      date: daysAgo(33, 15),
      party: "M. Bernard",
      note: "Prix discute",
      createdAt: stamp,
    },
  ];

  for (const product of products) {
    product.referenceNormalized = product.reference.toLocaleLowerCase("fr");
  }
  let receiptSequence = 0;
  for (const movement of movements) {
    const product = products.find((item) => item.id === movement.productId);
    const sale = movement.type === "sortie" && movement.reason === "vente";
    if (sale) receiptSequence += 1;
    Object.assign(movement, {
      unitPriceCents: Math.round(movement.unitPrice * 100),
      unitCost: sale ? product?.purchasePrice ?? 0 : 0,
      unitCostCents: sale ? Math.round((product?.purchasePrice ?? 0) * 100) : 0,
      vatRate: 20,
      pricesAreTtc: 1,
      receiptNumber: sale
        ? formatReceiptNumber(new Date(movement.date).getFullYear(), receiptSequence)
        : undefined,
      productReference: product?.reference ?? "",
      productName: product?.name ?? "",
      updatedAt: movement.createdAt,
      migrationQuality: "exact",
    });
  }

  await db.transaction("rw", db.products, db.movements, db.settings, db.parties, async () => {
    await db.products.bulkAdd(products);
    await db.movements.bulkAdd(movements);
    await db.parties.bulkAdd(parties);
    const settings = await db.settings.get("main");
    await db.settings.put(
      withSettings(
        {
          businessName: settings?.businessName || "Atelier exemple",
          ownerName: settings?.ownerName || "",
          exampleLoaded: 1,
          onboarded: 1,
        },
        settings,
      ),
    );
  });
  bumpInventory();
}

export function isExampleId(id: string): boolean {
  return id.startsWith("ex-");
}

export async function clearExample() {
  await db.transaction("rw", db.products, db.movements, db.settings, db.parties, async () => {
    const products = await db.products.toArray();
    const exampleIds = new Set(products.filter((item) => isExampleId(item.id)).map((item) => item.id));
    const movements = await db.movements.toArray();
    const parties = await db.parties.toArray();
    if (exampleIds.size) await db.products.bulkDelete([...exampleIds]);
    const exampleMoves = movements.filter((item) => exampleIds.has(item.productId)).map((item) => item.id);
    if (exampleMoves.length) await db.movements.bulkDelete(exampleMoves);
    const exampleParties = parties.filter((item) => isExampleId(item.id)).map((item) => item.id);
    if (exampleParties.length) await db.parties.bulkDelete(exampleParties);
    const settings = await db.settings.get("main");
    if (settings) {
      await db.settings.put(withSettings({ exampleLoaded: 0 }, settings));
    }
  });
  bumpInventory();
}
