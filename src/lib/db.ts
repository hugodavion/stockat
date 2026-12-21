import Dexie, { type Table } from "dexie";
import { numberUnnumberedPurchases } from "@/lib/purchaseRegister";
import { formatReceiptNumber } from "@/lib/receipts";
import { newId } from "@/lib/format";
import { getLocalDevicePrefs, isLanClient, lanRpc, setLocalDevicePrefs, bumpLanRefresh } from "@/lib/lanClient";
import { SETTINGS_DEFAULTS, withSettings } from "@/lib/settings";
import { stockOf } from "@/lib/stock";
import type {
  DayClosure,
  InventoryCount,
  InventorySession,
  Movement,
  Party,
  Product,
  Reservation,
  RestorationCost,
  Sale,
  Settings,
  Photo,
  WebOrder,
} from "@/lib/types";

export class InventoryDB extends Dexie {
  photos!: Table<Photo, string>;
  products!: Table<Product, string>;
  movements!: Table<Movement, string>;
  settings!: Table<Settings, string>;
  parties!: Table<Party, string>;
  sales!: Table<Sale, string>;
  reservations!: Table<Reservation, string>;
  restorationCosts!: Table<RestorationCost, string>;
  inventorySessions!: Table<InventorySession, string>;
  inventoryCounts!: Table<InventoryCount, string>;
  closures!: Table<DayClosure, string>;
  webOrders!: Table<WebOrder, string>;

  constructor(name = "comptoir-atelier") {
    super(name);
    this.version(1).stores({
      products: "id, reference, category, archived, name",
      movements: "id, productId, date, type, reason",
      settings: "id",
    });
    this.version(2)
      .stores({
        products: "id, reference, category, archived, name, status",
        movements: "id, productId, date, type, reason, partyId",
        settings: "id",
        parties: "id, kind, name",
      })
      .upgrade(async (tx) => {
        const products = await tx.table("products").toArray();
        const movements = await tx.table("movements").toArray();
        for (const product of products) {
          const available = stockOf(product as Product, movements as Movement[]).available;
          let status = product.status || "en_stock";
          if (available <= 0) status = "vendu";
          else if (status === "vendu") status = "en_stock";
          await tx.table("products").update(product.id, { status });
        }
      });
    this.version(3)
      .stores({
        products: "id, &referenceNormalized, reference, category, archived, name, status",
        movements: "id, productId, date, type, reason, partyId, receiptNumber, voidedAt",
        settings: "id",
        parties: "id, kind, name, [kind+nameNormalized]",
      })
      .upgrade(async (tx) => {
        const products = (await tx.table("products").toArray()) as Product[];
        const movements = (await tx.table("movements").toArray()) as Movement[];
        const settings = (await tx.table("settings").get("main")) as Settings | undefined;
        const parties = (await tx.table("parties").toArray()) as Party[];
        const productById = new Map(products.map((product) => [product.id, product]));
        const partyById = new Map(parties.map((party) => [party.id, party]));
        const usedReferences = new Set<string>();

        for (const product of products) {
          const base = product.reference.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
          let normalized = base || product.id;
          let suffix = 2;
          while (usedReferences.has(normalized)) {
            normalized = `${base}-${suffix}`;
            suffix += 1;
          }
          usedReferences.add(normalized);
          await tx.table("products").update(product.id, { referenceNormalized: normalized });
        }

        for (const party of parties) {
          await tx.table("parties").update(party.id, {
            nameNormalized: party.name.trim().replace(/\s+/g, " ").toLocaleLowerCase("fr"),
          });
        }

        const sequenceByYear = new Map<number, number>();
        for (const movement of [...movements].sort((a, b) => a.date.localeCompare(b.date))) {
          const product = productById.get(movement.productId);
          const party = movement.partyId ? partyById.get(movement.partyId) : undefined;
          const sale = movement.type === "sortie" && movement.reason === "vente";
          const year = new Date(movement.date).getFullYear();
          const sequence = (sequenceByYear.get(year) ?? 0) + 1;
          if (sale) sequenceByYear.set(year, sequence);
          await tx.table("movements").update(movement.id, {
            unitPriceCents: Math.round(movement.unitPrice * 100),
            unitCost: sale ? product?.purchasePrice ?? 0 : 0,
            unitCostCents: sale ? Math.round((product?.purchasePrice ?? 0) * 100) : 0,
            vatRate: settings?.vatRate ?? 20,
            pricesAreTtc: settings?.pricesAreTtc === 0 ? 0 : 1,
            receiptNumber: sale ? formatReceiptNumber(year, sequence) : undefined,
            productReference: product?.reference ?? "",
            productName: product?.name ?? "Article archivé",
            businessName: settings?.businessName ?? "",
            businessOwnerName: settings?.ownerName ?? "",
            businessAddress: settings?.address ?? "",
            businessPhone: settings?.phone ?? "",
            businessSiret: settings?.siret ?? "",
            partyAddress: party?.address ?? "",
            partyPhone: party?.phone ?? "",
            partyEmail: party?.email ?? "",
            updatedAt: movement.createdAt,
            migrationQuality: "estimated",
          });
        }
      });
    this.version(4)
      .stores({
        products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
        movements:
          "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
        settings: "id",
        parties: "id, kind, name, [kind+nameNormalized]",
        sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
        reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
        restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
        inventorySessions: "id, status, startedAt",
        inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
      })
      .upgrade(async (tx) => {
        const products = (await tx.table("products").toArray()) as Product[];
        const movements = (await tx.table("movements").toArray()) as Movement[];
        for (const product of products) {
          await tx.table("products").update(product.id, {
            widthCm: product.widthCm ?? null,
            heightCm: product.heightCm ?? null,
            depthCm: product.depthCm ?? null,
            lengthCm: product.lengthCm ?? null,
            diameterCm: product.diameterCm ?? null,
            material: product.material ?? "",
            era: product.era ?? "",
            style: product.style ?? "",
            condition: product.condition ?? "non_renseigne",
            storageLocation: product.storageLocation ?? "",
            provenance: product.provenance ?? "",
            supplierInvoiceNumber: product.supplierInvoiceNumber ?? "",
          });
        }
        for (const movement of movements.filter(
          (item) => item.type === "sortie" && item.reason === "vente",
        )) {
          const saleId = movement.saleId ?? `legacy-sale:${movement.id}`;
          const sale: Sale = {
            id: saleId,
            receiptNumber: movement.receiptNumber ?? movement.id.slice(0, 12).toUpperCase(),
            date: movement.date,
            partyId: movement.partyId,
            customerName: movement.party ?? "",
            customerAddress: movement.partyAddress ?? "",
            customerPhone: movement.partyPhone ?? "",
            customerEmail: movement.partyEmail ?? "",
            paymentMethod: "non_renseigne",
            paymentReference: "",
            deliveryStatus: "non_requise",
            deliveryAddress: "",
            deliveryFeeCents: 0,
            deliveryNote: "",
            depositCents: 0,
            businessName: movement.businessName ?? "",
            businessOwnerName: movement.businessOwnerName ?? "",
            businessAddress: movement.businessAddress ?? "",
            businessPhone: movement.businessPhone ?? "",
            businessSiret: movement.businessSiret ?? "",
            note: "",
            status: movement.voidedAt ? "voided" : "active",
            createdAt: movement.createdAt,
            updatedAt: movement.updatedAt ?? movement.createdAt,
            voidedAt: movement.voidedAt,
          };
          await tx.table("sales").put(sale);
          const purchaseCost = movement.unitCostCents ?? Math.round((movement.unitCost ?? 0) * 100);
          await tx.table("movements").update(movement.id, {
            saleId,
            purchaseUnitCostCents: purchaseCost,
            restorationUnitCostCents: 0,
          });
        }
      });
    // 1.2.0 : les photos quittent la fiche article pour une table a part.
    // Les fiches se chargent sans les images et les sauvegardes automatiques
    // n'ont plus a recopier toutes les photos a chaque modification.
    this.version(5)
      .stores({
        products: "id, &referenceNormalized, reference, category, archived, name, status, storageLocation",
        movements:
          "id, productId, date, type, reason, partyId, receiptNumber, voidedAt, saleId, inventorySessionId, [partyId+date]",
        settings: "id",
        parties: "id, kind, name, [kind+nameNormalized]",
        sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, [partyId+date]",
        reservations: "id, productId, partyId, status, expiresAt, [productId+status], [partyId+createdAt]",
        restorationCosts: "id, productId, date, kind, voidedAt, [productId+date]",
        inventorySessions: "id, status, startedAt",
        inventoryCounts: "id, sessionId, productId, movementId, &[sessionId+productId]",
        photos: "id, productId",
      })
      .upgrade(async (tx) => {
        const products = (await tx.table("products").toArray()) as Product[];
        for (const product of products) {
          if (!product.photo || product.photoIds?.length) continue;
          const id = newId();
          await tx.table("photos").add({
            id,
            productId: product.id,
            dataUrl: product.photo,
            createdAt: product.updatedAt || product.createdAt,
          } satisfies Photo);
          await tx.table("products").update(product.id, { photoIds: [id], photo: null });
        }
      });
    // v6 (1.4.0): fixed order numbers in the purchase register. Existing purchases
    // are numbered in the order the register already showed (date, then time of
    // entry), so the numbers a shop has already seen do not change. No index added.
    this.version(6)
      .stores({})
      .upgrade(async (tx) => {
        const movements = (await tx.table("movements").toArray()) as Movement[];
        for (const move of numberUnnumberedPurchases(movements)) {
          await tx.table("movements").update(move.id, { registerNumber: move.registerNumber });
        }
      });
    // v7 (1.5.0): day closures of the receipts book (optional setting). Only a
    // new table: nothing existing is touched, closures are made at startup.
    this.version(7).stores({ closures: "id, day" });
    // v8: optional web sync support (externalOrderId indexes + webOrders table).
    this.version(8).stores({
      sales: "id, receiptNumber, date, partyId, status, paymentMethod, deliveryStatus, externalOrderId, [partyId+date]",
      reservations: "id, productId, partyId, status, expiresAt, externalOrderId, [productId+status], [partyId+createdAt]",
      webOrders: "externalOrderId, status, createdAt",
    });
  }
}

export const db = new InventoryDB();

export const inventoryBus = new EventTarget();

export function bumpInventory() {
  inventoryBus.dispatchEvent(new Event("change"));
}

export async function ensureSettings(): Promise<Settings> {
  const current = await db.settings.get("main");
  if (!current) {
    await db.settings.put(SETTINGS_DEFAULTS);
    return SETTINGS_DEFAULTS;
  }
  const next = withSettings({}, current);
  const needsNormalize =
    current.vatRate == null ||
    current.pricesAreTtc == null ||
    current.theme == null ||
    current.address == null ||
    current.phone == null ||
    current.siret == null;
  if (needsNormalize) await db.settings.put(next);
  if (next.exampleLoaded === 1) {
    await stripLegacyExampleCatalog();
    bumpInventory();
    const cleaned = await db.settings.get("main");
    return cleaned ? withSettings({}, cleaned) : SETTINGS_DEFAULTS;
  }
  return next;
}

function isLegacyExampleId(id: string): boolean {
  return id.startsWith("ex-");
}

async function stripLegacyExampleCatalog() {
  await db.transaction("rw", db.products, db.movements, db.settings, db.parties, async () => {
    const settings = await db.settings.get("main");
    if (!settings || settings.exampleLoaded !== 1) return;
    const products = await db.products.toArray();
    const exampleIds = new Set(products.filter((item) => isLegacyExampleId(item.id)).map((item) => item.id));
    if (exampleIds.size) await db.products.bulkDelete([...exampleIds]);
    const movements = await db.movements.toArray();
    const exampleMoves = movements.filter((item) => exampleIds.has(item.productId)).map((item) => item.id);
    if (exampleMoves.length) await db.movements.bulkDelete(exampleMoves);
    const parties = await db.parties.toArray();
    const exampleParties = parties.filter((item) => isLegacyExampleId(item.id)).map((item) => item.id);
    if (exampleParties.length) await db.parties.bulkDelete(exampleParties);
    await db.settings.put(withSettings({ exampleLoaded: 0 }, settings));
  });
}

export async function saveSettings(partial: Partial<Settings>) {
  if (isLanClient()) {
    const rest: Partial<Settings> = { ...partial };
    // Keep layout and zoom preferences strictly local to this phone/tablet.
    if ("articlesView" in rest) {
      setLocalDevicePrefs({ articlesView: rest.articlesView });
      delete rest.articlesView;
    }
    if ("textSize" in rest) {
      setLocalDevicePrefs({ textSize: rest.textSize });
      delete rest.textSize;
    }
    let updated: Settings | undefined;
    if (Object.keys(rest).length > 0) {
      updated = await lanRpc<Settings>("saveSettings", rest);
    }
    bumpLanRefresh();
    bumpInventory();
    const local = getLocalDevicePrefs();
    return withSettings({ ...local }, updated ?? {});
  }
  const current = await ensureSettings();
  const next = withSettings(partial, current);
  await db.settings.put(next);
  bumpInventory();
  return next;
}
