import { bumpInventory, db } from "@/lib/db";
import { bumpLanRefresh, isLanClient, lanRpc } from "@/lib/lanClient";
import { newId, nowIso } from "@/lib/format";
import type { Party, PartyKind, SellerIdentity } from "@/lib/types";

export type SavePartyInput = {
  id: string;
  kind: PartyKind;
  name: string;
  phone: string;
  email: string;
  address: string;
  note: string;
  wishes?: string;
  identity?: SellerIdentity;
  createdAt?: string;
};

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
  if (isLanClient()) {
    const id = await lanRpc<string | undefined>("upsertParty", { kind, name });
    bumpLanRefresh();
    return id;
  }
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

/** Creates or updates a party card while checking duplicates freshly inside Dexie. */
export async function saveParty(input: SavePartyInput): Promise<Party> {
  if (isLanClient()) {
    const saved = await lanRpc<Party>("saveParty", input);
    bumpLanRefresh();
    return saved;
  }
  const name = input.name.trim();
  if (!name) throw new Error("Le nom est obligatoire.");
  const normalized = name.replace(/\s+/g, " ").toLocaleLowerCase("fr");
  let saved!: Party;
  await db.transaction("rw", db.parties, async () => {
    const all = await db.parties.toArray();
    const duplicate = all.some(
      (item) =>
        item.id !== input.id &&
        item.kind === input.kind &&
        (item.nameNormalized ?? item.name.toLocaleLowerCase("fr")) === normalized,
    );
    if (duplicate) throw new Error("Une fiche portant ce nom existe déjà.");
    const existing = await db.parties.get(input.id);
    const stamp = nowIso();
    saved = {
      id: input.id,
      kind: input.kind,
      name,
      nameNormalized: normalized,
      phone: input.phone.trim(),
      email: input.email.trim(),
      address: input.address.trim(),
      note: input.note.trim(),
      wishes: input.kind === "client" ? (input.wishes ?? "").trim() : existing?.wishes,
      notifiedProductIds: existing?.notifiedProductIds,
      identity:
        input.kind !== "client" && input.identity && Object.values(input.identity).some((value) => value?.trim())
          ? input.identity
          : undefined,
      createdAt: existing?.createdAt ?? input.createdAt ?? stamp,
      updatedAt: stamp,
    };
    await db.parties.put(saved);
  });
  bumpInventory();
  return saved;
}

/** Deletes a party card after checking active reservations and consignment locks freshly in Dexie. */
export async function deleteParty(partyId: string): Promise<void> {
  if (isLanClient()) {
    await lanRpc("deleteParty", { partyId });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", [db.parties, db.movements, db.sales, db.reservations, db.products], async () => {
    const activeReservations = await db.reservations
      .where("partyId")
      .equals(partyId)
      .filter((item) => item.status === "active")
      .count();
    if (activeReservations > 0) {
      throw new Error("Annulez ou convertissez les réservations actives avant de supprimer ce client.");
    }
    const consigned = await db.products
      .filter((product) => product.consignment?.partyId === partyId)
      .count();
    if (consigned > 0) {
      throw new Error("Ce déposant est lié à des pièces en dépôt-vente et ne peut pas être supprimé.");
    }
    await db.parties.delete(partyId);
    await db.movements.where("partyId").equals(partyId).modify({ partyId: undefined });
    await db.sales.where("partyId").equals(partyId).modify({ partyId: undefined });
  });
  bumpInventory();
}

/** Marks a product as already signaled to a client's wish list. */
export async function markWishNotified(partyId: string, productId: string): Promise<void> {
  if (isLanClient()) {
    await lanRpc("markWishNotified", { partyId, productId });
    bumpLanRefresh();
    return;
  }
  await db.transaction("rw", db.parties, async () => {
    const party = await db.parties.get(partyId);
    if (!party) return;
    const next = new Set(party.notifiedProductIds ?? []);
    next.add(productId);
    await db.parties.update(partyId, {
      notifiedProductIds: [...next],
      updatedAt: nowIso(),
    });
  });
  bumpInventory();
}
