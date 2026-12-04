import { categoryList } from "@/lib/categories";
import type { Settings } from "@/lib/types";

/**
 * Rayons: a level above the categories (Meubles: Table, Chaise…; Vêtements:
 * Robe, Pantalon…). A product's rayon comes from its category through the
 * settings, so nothing is written on the products themselves.
 */

type RayonSettings = Pick<Settings, "rayons" | "categoryRayons" | "categories"> | null | undefined;
type RayonPatch = Pick<Settings, "rayons" | "categoryRayons" | "categories">;

export const DEFAULT_RAYON = "Meubles";
export const CLOTHING_RAYON = "Vêtements";
export const CLOTHING_CATEGORIES = ["Haut", "Pantalon", "Jupe", "Robe", "Veste / Manteau", "Chaussures", "Sac", "Accessoire"];

const key = (name: string) => name.trim().toLocaleLowerCase("fr");

/** Rayons in display order; one "Meubles" rayon when none is set. */
export function rayonList(settings: RayonSettings): string[] {
  return settings?.rayons?.length ? settings.rayons : [DEFAULT_RAYON];
}

/** Rayon of a category; a category not filed (or unknown) is in the first rayon. */
export function rayonOf(category: string, settings: RayonSettings): string {
  const rayons = rayonList(settings);
  const wanted = key(category);
  for (const [name, rayon] of Object.entries(settings?.categoryRayons ?? {})) {
    if (key(name) === wanted && rayons.includes(rayon)) return rayon;
  }
  return rayons[0];
}

/** Categories offered in a rayon: the shop's list plus those still carried by a product. */
export function categoriesOf(rayon: string, settings: RayonSettings, products: { category: string }[]): string[] {
  return categoryList(settings, products).filter((category) => rayonOf(category, settings) === rayon);
}

/** Keeps only the items of a rayon ("tous" keeps everything). */
export function filterByRayon<T extends { category: string }>(items: T[], rayon: string, settings: RayonSettings): T[] {
  if (rayon === "tous") return items;
  return items.filter((item) => rayonOf(item.category, settings) === rayon);
}

/** The shop's clothing rayon however it was typed ("vêtements"), or undefined. */
const clothingRayonIn = (settings: RayonSettings) =>
  rayonList(settings).find((name) => key(name) === key(CLOTHING_RAYON));

/** Whether the shop already has a Vêtements rayon (any letter case). */
export function hasClothingRayon(settings: RayonSettings): boolean {
  return Boolean(clothingRayonIn(settings));
}

/**
 * The rayon tab to show: the chosen one, or "tous" once it no longer exists
 * (renamed or removed in Réglages), so the list never stays empty for nothing.
 */
export function shownRayon(chosen: string, settings: RayonSettings): string {
  const rayons = rayonList(settings);
  return rayons.length > 1 && rayons.includes(chosen) ? chosen : "tous";
}

/** Adds the Vêtements rayon and its usual categories (nothing twice). */
export function withClothingRayon(settings: RayonSettings): RayonPatch {
  const rayons = rayonList(settings);
  // Reuse a rayon the shop typed itself ("vêtements"): adding a second one would be
  // merged away by the settings normalization, leaving the categories unfiled.
  const existing = clothingRayonIn(settings);
  const target = existing ?? CLOTHING_RAYON;
  const nextRayons = existing ? rayons : [...rayons, CLOTHING_RAYON];
  const categories = categoryList(settings);
  const known = new Set(categories.map(key));
  const categoryRayons = { ...settings?.categoryRayons };
  for (const name of CLOTHING_CATEGORIES) {
    if (!known.has(key(name))) categories.push(name);
    // An existing category of that name keeps its rayon if the shop filed it elsewhere.
    if (!Object.keys(categoryRayons).some((item) => key(item) === key(name))) categoryRayons[name] = target;
  }
  return { rayons: nextRayons, categories, categoryRayons };
}

/** Files a category in a rayon (the first rayon needs no entry). */
export function moveCategory(settings: RayonSettings, category: string, rayon: string): RayonPatch {
  const categoryRayons = Object.fromEntries(
    Object.entries(settings?.categoryRayons ?? {}).filter(([name]) => key(name) !== key(category)),
  );
  if (rayon !== rayonList(settings)[0]) categoryRayons[category] = rayon;
  return { rayons: rayonList(settings), categoryRayons };
}

/** A renamed category keeps its rayon (renaming already rewrites its products). */
export function renameCategoryRayon(settings: RayonSettings, from: string, to: string): RayonPatch {
  return moveCategory(moveCategoryOut(settings, from), to, rayonOf(from, settings));
}

function moveCategoryOut(settings: RayonSettings, category: string): RayonSettings {
  return { ...settings, categoryRayons: moveCategory(settings, category, rayonList(settings)[0]).categoryRayons };
}

/** Renames a rayon; its categories follow. */
export function renameRayon(settings: RayonSettings, from: string, to: string): RayonPatch {
  return {
    rayons: rayonList(settings).map((name) => (name === from ? to : name)),
    categoryRayons: Object.fromEntries(
      Object.entries(settings?.categoryRayons ?? {}).map(([category, rayon]) => [category, rayon === from ? to : rayon]),
    ),
  };
}

/** Removes an empty rayon; refuses one that still holds categories. */
export function removeRayon(settings: RayonSettings, name: string): RayonPatch {
  const first = rayonList(settings)[0];
  const holds = name === first || Object.values(settings?.categoryRayons ?? {}).includes(name);
  if (holds) throw new Error("Ce rayon contient encore des catégories.");
  return { rayons: rayonList(settings).filter((item) => item !== name), categoryRayons: settings?.categoryRayons };
}
