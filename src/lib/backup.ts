import { forgetClosingCheck } from "@/lib/closuresStore";
import { bumpInventory, db } from "@/lib/db";
import { withMaintenanceLock } from "@/lib/maintenanceLock";
import { numberUnnumberedPurchases } from "@/lib/purchaseRegister";
import { withSettings } from "@/lib/settings";
import {
  collectPhotos,
  linkLegacySalesAndReceipts,
  normalizeMovement,
  normalizeParties,
  normalizeProduct,
  normalizeSales,
  withoutLocalPreferences,
} from "@/lib/backupNormalize";
import { assertBackup, type BackupFile } from "@/lib/backupValidation";

export type { BackupFile };

const ALL_TABLES = () => [
  db.products, db.movements, db.settings, db.parties, db.sales, db.reservations,
  db.restorationCosts, db.inventorySessions, db.inventoryCounts, db.photos, db.closures, db.webOrders,
];

function pauseWebSyncAfterDataReplace() {
  if (typeof window === "undefined") return;
  void window.stockat?.webSyncSetPausedAfterRestore?.(true).catch(() => undefined);
}

export async function exportBackup(options: { photos?: boolean } = {}): Promise<BackupFile> {
  const withPhotos = options.photos !== false;
  return db.transaction("r", ALL_TABLES(), async () => {
    const settings = await db.settings.get("main");
    const file: BackupFile = {
      version: 6 as const,
      exportedAt: new Date().toISOString(),
      // The articles layout is this computer's preference: not carried to another one.
      settings: settings ? withoutLocalPreferences(settings) : undefined,
      products: await db.products.toArray(),
      movements: await db.movements.toArray(),
      parties: await db.parties.toArray(),
      sales: await db.sales.toArray(),
      reservations: await db.reservations.toArray(),
      restorationCosts: await db.restorationCosts.toArray(),
      inventorySessions: await db.inventorySessions.toArray(),
      inventoryCounts: await db.inventoryCounts.toArray(),
      closures: await db.closures.toArray(),
      webOrders: await db.webOrders.toArray(),
    };
    if (withPhotos) file.photos = await db.photos.toArray();
    return file;
  });
}

/** Primary keys of all stored photos (used for incremental desktop photo backups). */
export async function listPhotoIds(): Promise<string[]> {
  return (await db.photos.toCollection().primaryKeys()) as string[];
}

/** Copies any photo not yet present in the desktop backup folder to disk. */
export async function syncDesktopPhotos(): Promise<void> {
  if (typeof window === "undefined") return;
  const desktop = window.stockat;
  if (!desktop?.backupPhotoIndex || !desktop.backupPhoto) return;
  const saved = new Set(await desktop.backupPhotoIndex());
  for (const id of await listPhotoIds()) {
    if (saved.has(id)) continue;
    const photo = await db.photos.get(id);
    if (photo) await desktop.backupPhoto(id, photo.dataUrl);
  }
}

/** Validates a parsed backup before touching local data or safety snapshots. */
export function validateBackup(input: unknown): BackupFile {
  assertBackup(input);
  return input;
}

export async function importBackup(value: unknown) {
  return withMaintenanceLock("restauration de sauvegarde", async () => {
    // The data is replaced: the next closing check must read the whole book.
    forgetClosingCheck();
    assertBackup(value);
    const data = value;
  const parties = normalizeParties(data.parties);
  const products = data.products.map(normalizeProduct);
  const photos = await collectPhotos(products, Array.isArray(data.photos) ? data.photos : []);
  const productsById = new Map(products.map((product) => [product.id, product]));
  const partiesById = new Map(parties.map((party) => [party.id, party]));
  const settings = data.settings ? withSettings({}, data.settings) : undefined;
  // Read before the tables are cleared (see the 1.5 options below).
  const current = await db.settings.get("main");
  const movements = data.movements.map((move) =>
    normalizeMovement(
      move,
      productsById.get(move.productId),
      move.partyId ? partiesById.get(move.partyId) : undefined,
      settings,
      data.version,
    ),
  );
  const sales = normalizeSales(data.sales, movements);
  linkLegacySalesAndReceipts(movements);
  // Backups made before 1.4.0 have no register numbers: assign them chronologically.
  numberUnnumberedPurchases(movements);

  const reservations = Array.isArray(data.reservations) ? data.reservations : [];
  const restorationCosts = Array.isArray(data.restorationCosts) ? data.restorationCosts : [];
  const inventorySessions = Array.isArray(data.inventorySessions) ? data.inventorySessions : [];
  const inventoryCounts = Array.isArray(data.inventoryCounts) ? data.inventoryCounts : [];
  // A backup made before 1.5.0 has no closures: rebuilt at next startup if the setting is on.
  const closures = Array.isArray(data.closures) ? data.closures : [];
  const webOrders = Array.isArray(data.webOrders) ? data.webOrders : [];

  await db.transaction("rw", ALL_TABLES(), async () => {
    await db.photos.clear();
    if (photos.length) await db.photos.bulkAdd(photos);
    await db.products.clear();
    await db.movements.clear();
    await db.settings.clear();
    await db.parties.clear();
    await db.sales.clear();
    await db.reservations.clear();
    await db.restorationCosts.clear();
    await db.inventorySessions.clear();
    await db.inventoryCounts.clear();
    await db.closures.clear();
    await db.webOrders.clear();
    if (products.length) await db.products.bulkAdd(products);
    if (movements.length) await db.movements.bulkAdd(movements);
    if (parties.length) await db.parties.bulkAdd(parties);
    if (settings) {
      // Backups made before 1.5 (format < 6) know nothing of the 1.5 options:
      // keep the shop's current choice instead of turning them off.
      if (data.version < 6) {
        if (current?.closeDays) settings.closeDays = true;
        if (current?.consignment) settings.consignment = true;
      }
      // The VAT question stays answered, and the articles layout stays this computer's.
      if (current?.vatAsked) settings.vatAsked = 1;
      if (current?.articlesView) settings.articlesView = current.articlesView;
      else delete settings.articlesView;
      await db.settings.put(settings);
    }
    if (sales.length) await db.sales.bulkAdd(sales);
    if (reservations.length) await db.reservations.bulkAdd(reservations);
    if (restorationCosts.length) await db.restorationCosts.bulkAdd(restorationCosts);
    if (inventorySessions.length) await db.inventorySessions.bulkAdd(inventorySessions);
    if (inventoryCounts.length) await db.inventoryCounts.bulkAdd(inventoryCounts);
    if (closures.length) await db.closures.bulkAdd(closures);
    if (webOrders.length) await db.webOrders.bulkAdd(webOrders);
  });
  pauseWebSyncAfterDataReplace();
  bumpInventory();
  });
}

export async function resetAll() {
  return withMaintenanceLock("effacement des données", async () => {
    // The data is replaced: the next closing check must read the whole book.
    forgetClosingCheck();
    await db.transaction("rw", ALL_TABLES(), async () => {
      await db.photos.clear();
      await db.products.clear();
      await db.movements.clear();
      await db.settings.clear();
      await db.parties.clear();
      await db.sales.clear();
      await db.reservations.clear();
      await db.restorationCosts.clear();
      await db.inventorySessions.clear();
      await db.inventoryCounts.clear();
      await db.closures.clear();
      await db.webOrders.clear();
    });
    pauseWebSyncAfterDataReplace();
    bumpInventory();
  });
}
