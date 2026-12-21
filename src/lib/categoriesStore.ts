import { categoryList, cleanCategory } from "@/lib/categories";
import { bumpInventory, db, ensureSettings } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { nowIso } from "@/lib/format";
import { moveCategory, rayonList, renameCategoryRayon } from "@/lib/rayons";
import { withSettings } from "@/lib/settings";

const FALLBACK_CATEGORY = "Autre";
const sameName = (a: string, b: string) => a.toLocaleLowerCase("fr") === b.toLocaleLowerCase("fr");

/**
 * Atomically renames (or merges) a category across all products and settings.
 */
export async function renameCategory(from: string, rawTo: string): Promise<{ count: number; target: string }> {
  if (isLanClient()) {
    const res = await lanRpc<{ count: number; target: string }>("renameCategory", { from, to: rawTo });
    bumpLanRefresh();
    return res;
  }
  const to = cleanCategory(rawTo);
  if (!to) throw new Error("Donnez un nom à la catégorie.");
  if (to === from) return { count: 0, target: from };

  let count = 0;
  let target = to;
  await db.transaction("rw", db.products, db.settings, async () => {
    const settings = await ensureSettings();
    const products = await db.products.toArray();
    const list = categoryList(settings, products);
    const rayons = rayonList(settings);
    const merged = list.find((item) => item !== from && sameName(item, to));
    target = merged ?? to;

    const updatedAt = nowIso();
    count = await db.products.where("category").equals(from).modify({ category: target, updatedAt });

    const nextList = merged
      ? list.filter((item) => item !== from)
      : list.map((item) => (item === from ? target : item));
    const patch = merged ? moveCategory(settings, from, rayons[0]) : renameCategoryRayon(settings, from, target);
    await db.settings.put(withSettings({ categories: nextList, ...patch }, settings));
  });
  bumpInventory();
  return { count, target };
}

/**
 * Atomically removes a category, moving its articles to "Autre", and updates settings.
 */
export async function removeCategory(name: string): Promise<{ count: number }> {
  if (isLanClient()) {
    const res = await lanRpc<{ count: number }>("removeCategory", { name });
    bumpLanRefresh();
    return res;
  }
  let count = 0;
  await db.transaction("rw", db.products, db.settings, async () => {
    const settings = await ensureSettings();
    const products = await db.products.toArray();
    const list = categoryList(settings, products);
    const rayons = rayonList(settings);
    const updatedAt = nowIso();
    count = await db.products.where("category").equals(name).modify({ category: FALLBACK_CATEGORY, updatedAt });

    const nextList = list.filter((item) => item !== name);
    if (!nextList.includes(FALLBACK_CATEGORY)) nextList.push(FALLBACK_CATEGORY);
    await db.settings.put(withSettings({ categories: nextList, ...moveCategory(settings, name, rayons[0]) }, settings));
  });
  bumpInventory();
  return { count };
}
