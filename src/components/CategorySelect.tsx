"use client";

import { useMemo, useState } from "react";
import { useInventory } from "@/hooks/useInventory";
import { categoryList, cleanCategory, MAX_CATEGORY_LENGTH } from "@/lib/categories";
import { saveSettings } from "@/lib/db";
import { categoriesOf, moveCategory } from "@/lib/rayons";

const NEW = "__nouvelle__";

/**
 * Liste des categories avec une entree "Nouvelle categorie..." qui permet
 * d'en creer une sans quitter le formulaire. La categorie creee est
 * enregistree dans les reglages et proposee partout ensuite.
 */
export function CategorySelect({
  value,
  onChange,
  disabled,
  id,
  rayon,
}: {
  value: string;
  onChange: (category: string) => void;
  disabled?: boolean;
  id?: string;
  /** Only the categories of this rayon (a new category is filed in it). */
  rayon?: string;
}) {
  const { settings, products } = useInventory();
  const options = useMemo(() => {
    const list = rayon ? categoriesOf(rayon, settings, products) : categoryList(settings, products);
    return value && !list.includes(value) ? [...list, value] : list;
  }, [settings, products, value, rayon]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  async function add() {
    const name = cleanCategory(draft);
    if (!name) {
      setError("Donnez un nom à la catégorie.");
      return;
    }
    const existing = options.find((item) => item.toLocaleLowerCase("fr") === name.toLocaleLowerCase("fr"));
    if (existing) {
      onChange(existing);
    } else {
      try {
        await saveSettings({
          categories: [...categoryList(settings, products), name],
          ...(rayon ? moveCategory(settings, name, rayon) : {}),
        });
      } catch {
        setError("Impossible d'enregistrer la catégorie.");
        return;
      }
      onChange(name);
    }
    setAdding(false);
    setDraft("");
    setError("");
  }

  if (adding) {
    return (
      <span className="category-new">
        <input
          id={id}
          autoFocus
          value={draft}
          maxLength={MAX_CATEGORY_LENGTH}
          placeholder="Ex. Vaisselier, Enfant, Jardin..."
          aria-label="Nom de la nouvelle catégorie"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void add();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setAdding(false);
            }
          }}
        />
        <button type="button" className="btn btn-secondary" onClick={() => void add()}>
          Ajouter
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setAdding(false)}>
          Annuler
        </button>
        {error ? (
          <span className="form-error" role="alert">
            {error}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <select
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        if (event.target.value === NEW) {
          setAdding(true);
          setDraft("");
          setError("");
        } else {
          onChange(event.target.value);
        }
      }}
    >
      {options.map((item) => (
        <option key={item} value={item}>
          {item}
        </option>
      ))}
      <option value={NEW}>＋ Nouvelle catégorie…</option>
    </select>
  );
}
