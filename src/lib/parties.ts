import { db } from "@/lib/db";
import { newId, nowIso } from "@/lib/format";
import type { Party, PartyKind } from "@/lib/types";

export function emptyParty(kind: PartyKind): Omit<Party, "id" | "createdAt" | "updatedAt"> {
  return {
    kind,
    name: "",
    phone: "",
    email: "",
    address: "",
    note: "",
  };
}

export async function upsertParty(kind: PartyKind, name: string): Promise<string | undefined> {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return undefined;
  const existing = await db.parties
    .filter(
      (party) => party.kind === kind && party.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
    .first();
  if (existing) return existing.id;
  const stamp = nowIso();
  const id = newId();
  await db.parties.add({
    id,
    kind,
    name: trimmed,
    nameNormalized: trimmed.toLocaleLowerCase("fr"),
    phone: "",
    email: "",
    address: "",
    note: "",
    createdAt: stamp,
    updatedAt: stamp,
  });
  return id;
}
