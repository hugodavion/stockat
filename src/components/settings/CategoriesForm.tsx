"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { bumpInventory, db, saveSettings } from "@/lib/db";
import { categoryList, cleanCategory, MAX_CATEGORY_LENGTH } from "@/lib/categories";
import { nowIso } from "@/lib/format";
import type { Product, Settings } from "@/lib/types";

const FALLBACK_CATEGORY = "Autre";

export function CategoriesForm({
  settings,
  products,
  onMessage,
}: {
  settings: Settings;
  products: Product[];
  onMessage: (message: string) => void;
}) {
  const list = categoryList(settings, products);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const countOf = (name: string) => products.filter((item) => item.category === name).length;
  const sameName = (a: string, b: string) => a.toLocaleLowerCase("fr") === b.toLocaleLowerCase("fr");

  async function run(task: () => Promise<string>) {
    setBusy(true);
    setError("");
    try {
      onMessage(await task());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible de modifier les catégories.");
    } finally {
      setBusy(false);
    }
  }

  async function moveProducts(from: string, to: string) {
    const updatedAt = nowIso();
    await db.products.where("category").equals(from).modify({ category: to, updatedAt });
    bumpInventory();
  }

  function add() {
    const name = cleanCategory(draft);
    if (!name) return setError("Donnez un nom à la catégorie.");
    if (list.some((item) => sameName(item, name))) return setError(`« ${name} » existe déjà.`);
    void run(async () => {
      await saveSettings({ categories: [...list, name] });
      setDraft("");
      return `Catégorie « ${name} » ajoutée.`;
    });
  }

  function rename(from: string) {
    const to = cleanCategory(editValue);
    if (!to) return setError("Donnez un nom à la catégorie.");
    if (to === from) return setEditing(null);
    const merged = list.find((item) => item !== from && sameName(item, to));
    void run(async () => {
      const count = countOf(from);
      if (
        merged &&
        !(await confirmAction({
          title: "Fusionner les catégories",
          text: `« ${merged} » existe déjà. Les articles de « ${from} » (${count}) y seront rangés.`,
          confirmLabel: "Fusionner",
        }))
      ) {
        return "Renommage annulé.";
      }
      const target = merged ?? to;
      await moveProducts(from, target);
      const next = merged
        ? list.filter((item) => item !== from)
        : list.map((item) => (item === from ? target : item));
      await saveSettings({ categories: next });
      setEditing(null);
      return `« ${from} » devient « ${target} » (${count} article${count > 1 ? "s" : ""} mis à jour).`;
    });
  }

  function remove(name: string) {
    void run(async () => {
      const count = countOf(name);
      if (
        count > 0 &&
        !(await confirmAction({
          title: "Retirer la catégorie",
          text: `${count} article${count > 1 ? "s" : ""} dans « ${name} ». ${count > 1 ? "Ils passeront" : "Il passera"} dans « ${FALLBACK_CATEGORY} ».`,
          confirmLabel: "Retirer",
          danger: true,
        }))
      ) {
        return "Suppression annulée.";
      }
      if (count > 0) await moveProducts(name, FALLBACK_CATEGORY);
      const next = list.filter((item) => item !== name);
      if (!next.includes(FALLBACK_CATEGORY)) next.push(FALLBACK_CATEGORY);
      await saveSettings({ categories: next });
      return `Catégorie « ${name} » retirée.`;
    });
  }

  function move(name: string, step: -1 | 1) {
    const index = list.indexOf(name);
    const target = index + step;
    if (index < 0 || target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    void run(async () => {
      await saveSettings({ categories: next });
      return "Ordre des catégories enregistré.";
    });
  }

  return (
    <div className="form-stack padded">
      <ul className="category-list compact">
        {list.map((name, index) => {
          const count = countOf(name);
          return (
            <li key={name}>
              {editing === name ? (
                <input
                  autoFocus
                  value={editValue}
                  maxLength={MAX_CATEGORY_LENGTH}
                  aria-label={`Nouveau nom pour ${name}`}
                  onChange={(event) => setEditValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") rename(name);
                    if (event.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <span className="category-name">
                  {name}
                  <small>
                    {count} article{count > 1 ? "s" : ""}
                  </small>
                </span>
              )}
              <span className="category-actions">
                {editing === name ? (
                  <>
                    <Button type="button" variant="secondary" disabled={busy} onClick={() => rename(name)}>
                      Valider
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                      Annuler
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy || index === 0}
                      aria-label={`Monter ${name}`}
                      onClick={() => move(name, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy || index === list.length - 1}
                      aria-label={`Descendre ${name}`}
                      onClick={() => move(name, 1)}
                    >
                      ↓
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setEditing(name);
                        setEditValue(name);
                        setError("");
                      }}
                    >
                      Renommer
                    </Button>
                    {name !== FALLBACK_CATEGORY ? (
                      <Button type="button" variant="ghost" disabled={busy} onClick={() => remove(name)}>
                        Retirer
                      </Button>
                    ) : null}
                  </>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="category-add">
        <input
          value={draft}
          maxLength={MAX_CATEGORY_LENGTH}
          placeholder="Nouvelle catégorie (ex. Vaisselier, Enfant, Jardin)"
          aria-label="Nouvelle catégorie"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
        />
        <Button type="button" disabled={busy} onClick={add}>
          Ajouter
        </Button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
