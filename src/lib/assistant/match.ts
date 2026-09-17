import { fold, STOP, words } from "@/lib/assistant/normalize";
import type { Party, ProductRow } from "@/lib/types";

const SYN: Record<string, string[]> = {
  chair: ["chaise"],
  chairs: ["chaise", "chaises"],
  chaise: ["chair", "chairs"],
  chaises: ["chair", "chairs"],
  sofa: ["canape"],
  sofas: ["canape"],
  canape: ["sofa"],
  armchair: ["fauteuil"],
  fauteuil: ["armchair"],
  lamp: ["lampe", "luminaire"],
  lamps: ["lampe", "luminaire"],
  lampe: ["lamp"],
  mirror: ["miroir"],
  mirrors: ["miroir"],
  miroir: ["mirror"],
  stool: ["tabouret"],
  stools: ["tabouret"],
  tabouret: ["stool"],
  wardrobe: ["armoire"],
  wardrobes: ["armoire"],
  armoire: ["wardrobe"],
  bed: ["lit"],
  beds: ["lit"],
  lit: ["bed"],
  sideboard: ["buffet"],
  buffet: ["sideboard"],
};

function stems(token: string): string[] {
  const out = new Set<string>([token]);
  if (token.length > 3 && token.endsWith("s")) out.add(token.slice(0, -1));
  if (token.length > 4 && token.endsWith("es")) out.add(token.slice(0, -2));
  for (const item of [...out]) {
    for (const syn of SYN[item] ?? []) out.add(syn);
  }
  return [...out];
}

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
    if (STOP.has(token)) continue;
    if (token.length < 2) continue;
    if (token.length < 3 && q.length > 4) continue;
    if (stems(token).some((item) => hay.includes(item))) score += 4 + token.length;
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
    .filter((item) => item.score >= 5)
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
    .filter((item) => item.score >= 5)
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

function hayOf(row: ProductRow): string {
  return `${row.reference} ${row.name} ${row.description} ${row.category}`;
}

export function queryCoverage(query: string, hayRaw: string): number {
  const qTokens = words(query).filter((token) => !STOP.has(token) && token.length >= 3);
  if (!qTokens.length) return 0;
  const hay = fold(hayRaw);
  const matched = qTokens.filter((token) => stems(token).some((item) => hay.includes(item)));
  return matched.length / qTokens.length;
}

function extraTokens(query: string, hayRaw: string): string[] {
  const hay = fold(hayRaw);
  return words(query).filter(
    (token) => !STOP.has(token) && token.length >= 4 && !stems(token).some((item) => hay.includes(item)),
  );
}

function isKnownHit(query: string, row: ProductRow): boolean {
  const hay = hayOf(row);
  const extra = extraTokens(query, hay);
  const cov = queryCoverage(query, hay);
  if (extra.length >= 2) return false;
  if (extra.length === 1 && cov < 0.8) return false;
  return cov >= 0.55;
}

export function pickKnownProduct(query: string, rows: ProductRow[]): ProductRow | ProductRow[] | null {
  const hits = matchProducts(query, rows).filter((row) => isKnownHit(query, row));
  if (hits.length === 0) return null;
  if (hits.length === 1) return hits[0];
  const exactName = hits.filter((row) => fold(row.name) === fold(query));
  if (exactName.length === 1) return exactName[0];
  return hits;
}
