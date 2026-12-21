import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import { isLanClient } from "@/lib/lanClient";
import type { Product } from "@/lib/types";

export const MAX_PHOTOS = 8;

// Les photos vivent dans leur propre table : on les lit a la demande et on
// garde en memoire celles deja affichees.
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

export function loadPhoto(id: string): Promise<string | null> {
  if (isLanClient()) {
    return Promise.resolve(`/api/lan/photos/${encodeURIComponent(id)}`);
  }
  const known = cache.get(id);
  if (known) return Promise.resolve(known);
  const running = pending.get(id);
  if (running) return running;
  const task = db.photos
    .get(id)
    .then((photo) => {
      if (photo) cache.set(id, photo.dataUrl);
      return photo?.dataUrl ?? null;
    })
    .catch(() => null)
    .finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}

export function rememberPhoto(id: string, dataUrl: string) {
  cache.set(id, dataUrl);
}

export function forgetPhoto(id: string) {
  cache.delete(id);
}

/** Identifiants des photos d'un article (gere l'ancienne photo integree). */
export function photoIdsOf(product: Pick<Product, "photoIds">): string[] {
  return Array.isArray(product.photoIds) ? product.photoIds : [];
}

/** Image a afficher pour un article : photo principale, ou ancienne photo integree. */
export function useMainPhoto(product: Pick<Product, "photoIds" | "photo">): string | null {
  const id = photoIdsOf(product)[0];
  const [loaded, setLoaded] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!id || cache.has(id)) return;
    let alive = true;
    void loadPhoto(id).then((url) => {
      if (alive) setLoaded({ id, url });
    });
    return () => {
      alive = false;
    };
  }, [id]);
  if (!id) return product.photo ?? null;
  return cache.get(id) ?? (loaded?.id === id ? loaded.url : null);
}
