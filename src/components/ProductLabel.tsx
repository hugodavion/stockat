"use client";

import { useEffect } from "react";
import { useInventoryContext } from "@/components/InventoryProvider";
import { Button } from "@/components/ui";
import { money } from "@/lib/format";

const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
  "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
  "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", B: "nnwnnwnnw",
  C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn",
  G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww",
  O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn",
  S: "nnwnnnwwn", T: "nnnnwnwwn", U: "wwnnnnnnw", V: "nwwnnnnnw",
  W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn",
  "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", "$": "nwnwnwnnn",
  "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

function Barcode({ value }: { value: string }) {
  const safe = value.toUpperCase().replace(/[^0-9A-Z .$/+%-]/g, "-");
  const encoded = `*${safe}*`;
  let x = 8;
  const bars: Array<{ x: number; width: number }> = [];
  for (const character of encoded) {
    const pattern = CODE39[character] ?? CODE39["-"];
    pattern.split("").forEach((width, index) => {
      const size = width === "w" ? 3 : 1;
      if (index % 2 === 0) bars.push({ x, width: size });
      x += size;
    });
    x += 1;
  }
  return (
    <svg className="label-barcode" viewBox={`0 0 ${x + 8} 54`} role="img" aria-label={`Code-barres ${safe}`}>
      {bars.map((bar, index) => <rect key={index} x={bar.x} y="2" width={bar.width} height="42" />)}
      <text x={(x + 8) / 2} y="53" textAnchor="middle">{safe}</text>
    </svg>
  );
}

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
          <p>{[product.material, product.era, product.style].filter(Boolean).join(" · ")}</p>
          {dimensions ? <p>{dimensions}</p> : null}
          <strong>{money(product.salePrice)}</strong>
          <Barcode value={product.reference} />
        </article>
      </section>
    </div>
  );
}
