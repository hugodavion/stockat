import { fold, STOP, words } from "@/lib/assistant/normalize";
import type { Party, ProductRow } from "@/lib/types";

function scoreHay(query: string, hayRaw: string): number {
  const q = fold(query);
  const hay = fold(hayRaw);
  if (!q || !hay) return 0;
  if (hay === q) return 100;
  const compact = (value: string) => value.replace(/\s/g, "");
  if (compact(hay) === compact(q)) return 95;
  let score = 0;
  if (hay.includes(q) && q.length >= 3) score += 18 + q.length;
  for (const token of words(q)) {
    if (token.length < 3 || STOP.has(token)) continue;
    if (hay.includes(token)) score += 4 + token.length;
  }
  return score;
}

export function matchProducts(query: string, rows: ProductRow[]): ProductRow[] {
  const q = fold(query);
  if (!q) return [];
  const refHit = rows.filter((row) => {
    const ref = fold(row.reference).replace(/[-\s]/g, "");
    const needle = q.replace(/[-\s]/g, "");
    return ref === needle || fold(row.reference) === q;
  });
  if (refHit.length) return refHit;

  const scored = rows
    .map((row) => ({
      row,
      score: scoreHay(q, `${row.reference} ${row.name} ${row.description} ${row.category}`),
    }))
    .filter((item) => item.score >= 8)
    .sort((a, b) => b.score - a.score);
  const top = scored[0]?.score ?? 0;
  return scored.filter((item) => item.score >= top - 6).slice(0, 6).map((item) => item.row);
}

export function matchParties(query: string, parties: Party[]): Party[] {
  const q = fold(query);
  if (!q) return [];
  const scored = parties
    .map((party) => ({
      party,
      score: scoreHay(q, `${party.name} ${party.phone} ${party.address}`),
    }))
    .filter((item) => item.score >= 8)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 5).map((item) => item.party);
}

export function pickOneProduct(query: string, rows: ProductRow[]): ProductRow | ProductRow[] | null {
  const hits = matchProducts(query, rows);
  if (hits.length === 0) return null;
  if (hits.length === 1) return hits[0];
  const exactName = hits.filter((row) => fold(row.name) === fold(query));
  if (exactName.length === 1) return exactName[0];
  return hits;
}
