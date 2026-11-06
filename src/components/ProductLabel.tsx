"use client";

import { useEffect } from "react";
import { useInventoryContext } from "@/components/InventoryProvider";
import { Button } from "@/components/ui";
import { money } from "@/lib/format";

export function ProductLabel() {
  const { labelProductId, closeLabel, rows, settings } = useInventoryContext();
  const product = rows.find((row) => row.id === labelProductId);
  useEffect(() => {
    if (product) document.body.classList.add("printing-label");
    return () => document.body.classList.remove("printing-label");
  }, [product]);
  if (!product) return null;
  const dimensions = [
    product.widthCm && `L ${product.widthCm} cm`,
    product.heightCm && `H ${product.heightCm} cm`,
    product.depthCm && `P ${product.depthCm} cm`,
  ].filter(Boolean).join(" · ");
  const details = [product.material, product.era, product.style].filter(Boolean).join(" · ");
  return (
    <div className="label-overlay">
      <button className="modal-backdrop no-print" type="button" aria-label="Fermer" onClick={closeLabel} />
      <section className="label-panel" role="dialog" aria-modal="true" aria-labelledby="label-title">
        <header className="modal-head no-print">
          <div><p className="eyebrow">Aperçu</p><h2 id="label-title">Étiquette article</h2></div>
          <div className="page-actions"><Button variant="ghost" onClick={closeLabel}>Fermer</Button><Button onClick={() => window.print()}>Imprimer</Button></div>
        </header>
        <article className="product-label">
          <small>{settings?.businessName || "Stockat"}</small>
          <h1>{product.name}</h1>
          {details ? <p>{details}</p> : null}
          {dimensions ? <p>{dimensions}</p> : null}
          <strong>{money(product.salePrice)}</strong>
          {product.reference ? <p className="label-reference">Réf. {product.reference}</p> : null}
        </article>
      </section>
    </div>
  );
}
