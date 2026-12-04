"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { bumpInventory, db, saveSettings } from "@/lib/db";
import { categoryList, cleanCategory, MAX_CATEGORY_LENGTH } from "@/lib/categories";
import { MAX_RAYONS } from "@/lib/settings";
import { nowIso } from "@/lib/format";
import {
  CLOTHING_RAYON,
  moveCategory,
  rayonList,
  rayonOf,
  removeRayon,
  renameCategoryRayon,
  renameRayon,
  withClothingRayon,
} from "@/lib/rayons";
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
  const rayons = rayonList(settings);
  const several = rayons.length > 1;
  const [draft, setDraft] = useState("");
  // Rayon of the category being added, and the rayon being renamed.
  const [draftRayon, setDraftRayon] = useState(rayons[0]);
  const [rayonDraft, setRayonDraft] = useState("");
  const [editingRayon, setEditingRayon] = useState<string | null>(null);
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
      const rayon = rayons.includes(draftRayon) ? draftRayon : rayons[0];
      await saveSettings({ categories: [...list, name], ...moveCategory(settings, name, rayon) });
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
      // A renamed category stays in its rayon; a merged one takes the rayon of the one it joins.
      await saveSettings({
        categories: next,
        ...(merged ? moveCategory(settings, from, rayons[0]) : renameCategoryRayon(settings, from, target)),
      });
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
      await saveSettings({ categories: next, ...moveCategory(settings, name, rayons[0]) });
      return `Catégorie « ${name} » retirée.`;
    });
  }

  /** Moves a category up or down among the categories of its own rayon. */
  function move(name: string, step: -1 | 1) {
    const group = list.filter((item) => rayonOf(item, settings) === rayonOf(name, settings));
    const neighbour = group[group.indexOf(name) + step];
    if (!neighbour) return;
    const index = list.indexOf(name);
    const target = list.indexOf(neighbour);
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    void run(async () => {
      await saveSettings({ categories: next });
      return "Ordre des catégories enregistré.";
    });
  }

  function saveRayons(task: () => Partial<Settings>, done: string) {
    void run(async () => {
      await saveSettings(task());
      return done;
    });
  }

  function addRayon() {
    const name = cleanCategory(rayonDraft);
    if (!name) return setError("Donnez un nom au rayon.");
    if (rayons.some((item) => sameName(item, name))) return setError(`« ${name} » existe déjà.`);
    if (rayons.length >= MAX_RAYONS) return setError(`${MAX_RAYONS} rayons au plus.`);
    saveRayons(() => ({ rayons: [...rayons, name] }), `Rayon « ${name} » ajouté.`);
    setRayonDraft("");
  }

  function renameRayonTo(from: string) {
    const to = cleanCategory(rayonDraft);
    if (!to || to === from) return setEditingRayon(null);
    if (rayons.some((item) => item !== from && sameName(item, to))) return setError(`« ${to} » existe déjà.`);
    saveRayons(() => renameRayon(settings, from, to), `« ${from} » devient « ${to} ».`);
    setEditingRayon(null);
    setRayonDraft("");
  }

  /** One category row; `group` is the list it is ordered in (its rayon). */
  const categoryRow = (name: string, group: string[]) => {
    const index = group.indexOf(name);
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
                      disabled={busy || index === group.length - 1}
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
                    {several ? (
                      <select
                        aria-label={`Rayon de ${name}`}
                        value={rayonOf(name, settings)}
                        disabled={busy}
                        onChange={(event) =>
                          saveRayons(() => moveCategory(settings, name, event.target.value), `« ${name} » rangée dans « ${event.target.value} ».`)
                        }
                      >
                        {rayons.map((rayon) => (
                          <option key={rayon} value={rayon}>
                            {rayon}
                          </option>
                        ))}
                      </select>
                    ) : null}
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
  };

  return (
    <div className="form-stack padded">
      <div className="rayon-list">
        <p className="field-label">Rayons</p>
        <p className="muted">
          Un rayon regroupe des catégories (Meubles : Table, Chaise… ; Vêtements : Robe, Pantalon…). Il sert à filtrer les
          articles et le dépôt-vente.
        </p>
        <ul className="category-list compact">
          {rayons.map((rayon, index) => (
            <li key={rayon}>
              {editingRayon === rayon ? (
                <input
                  autoFocus
                  value={rayonDraft}
                  maxLength={MAX_CATEGORY_LENGTH}
                  aria-label={`Nouveau nom pour le rayon ${rayon}`}
                  onChange={(event) => setRayonDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") renameRayonTo(rayon);
                    if (event.key === "Escape") setEditingRayon(null);
                  }}
                />
              ) : (
                <span className="category-name">{rayon}</span>
              )}
              <span className="category-actions">
                {editingRayon === rayon ? (
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => renameRayonTo(rayon)}>
                    Valider
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setEditingRayon(rayon);
                      setRayonDraft(rayon);
                      setError("");
                    }}
                  >
                    Renommer
                  </Button>
                )}
                {index > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      try {
                        const patch = removeRayon(settings, rayon);
                        saveRayons(() => patch, `Rayon « ${rayon} » retiré.`);
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : "Impossible de retirer ce rayon.");
                      }
                    }}
                  >
                    Retirer
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        <div className="category-add">
          <input
            value={editingRayon ? "" : rayonDraft}
            maxLength={MAX_CATEGORY_LENGTH}
            placeholder="Nouveau rayon (ex. Vêtements, Jardin)"
            aria-label="Nouveau rayon"
            disabled={Boolean(editingRayon)}
            onChange={(event) => setRayonDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") addRayon();
            }}
          />
          <Button type="button" variant="secondary" disabled={busy || Boolean(editingRayon)} onClick={addRayon}>
            Ajouter le rayon
          </Button>
          {!rayons.includes(CLOTHING_RAYON) ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() => saveRayons(() => withClothingRayon(settings), "Rayon « Vêtements » ajouté avec ses catégories.")}
            >
              Ajouter le rayon Vêtements
            </Button>
          ) : null}
        </div>
      </div>
      {rayons.map((rayon) => {
        const group = list.filter((name) => rayonOf(name, settings) === rayon);
        return (
          <div key={rayon}>
            {several ? <p className="field-label">{rayon}</p> : null}
            <ul className="category-list compact">{group.map((name) => categoryRow(name, group))}</ul>
          </div>
        );
      })}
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
        {several ? (
          <select aria-label="Rayon de la nouvelle catégorie" value={draftRayon} onChange={(event) => setDraftRayon(event.target.value)}>
            {rayons.map((rayon) => (
              <option key={rayon} value={rayon}>
                {rayon}
              </option>
            ))}
          </select>
        ) : null}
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
