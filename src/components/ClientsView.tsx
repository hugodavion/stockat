"use client";

import { useMemo, useState } from "react";
import { Button, Empty, Field, Modal } from "@/components/ui";
import { confirmAction } from "@/components/ConfirmHost";
import { useInventory } from "@/hooks/useInventory";
import { useInventoryContext } from "@/components/InventoryProvider";
import { bumpInventory, db } from "@/lib/db";
import { formatDate, money, newId, nowIso } from "@/lib/format";
import type { Party, PartyKind } from "@/lib/types";

export function ClientsView() {
  const { parties, ready, movements, sales, reservations } = useInventory();
  const { openReceipt } = useInventoryContext();
  const [kind, setKind] = useState<"tous" | PartyKind>("tous");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Party | null | undefined>(undefined);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...parties]
      .sort((a, b) => a.name.localeCompare(b.name, "fr"))
      .filter((party) => {
        if (kind !== "tous" && party.kind !== kind) return false;
        if (!q) return true;
        return `${party.name} ${party.phone} ${party.email} ${party.address} ${party.note}`
          .toLowerCase()
          .includes(q);
      });
  }, [parties, kind, search]);

  if (!ready) return <div className="page-loading">Chargement des fiches...</div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Carnet d'adresses</p>
          <h1>Clients et fournisseurs</h1>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setEditing(stampParty("fournisseur"))}>
            Fournisseur
          </Button>
          <Button onClick={() => setEditing(stampParty("client"))}>Nouveau client</Button>
        </div>
      </header>

      <div className="toolbar">
        <input
          className="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Nom, téléphone, ville…"
        />
        <select value={kind} onChange={(e) => setKind(e.target.value as "tous" | PartyKind)}>
          <option value="tous">Tous</option>
          <option value="client">Clients</option>
          <option value="fournisseur">Fournisseurs</option>
          <option value="deposant">Déposants</option>
        </select>
        <span className="toolbar-count">
          {filtered.length} fiche{filtered.length > 1 ? "s" : ""}
        </span>
      </div>

      {filtered.length === 0 ? (
        <Empty
          title="Aucune fiche pour l'instant"
          text="Gardez ici les noms, telephones et adresses. Ils seront proposes au moment d'enregistrer un achat ou une vente."
          action={<Button onClick={() => setEditing(stampParty("client"))}>Ajouter une fiche</Button>}
        />
      ) : (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Type</th>
                <th>Téléphone</th>
                <th>Adresse</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((party) => (
                <tr key={party.id}>
                  <td>
                    <button type="button" className="linkish" onClick={() => setEditing(party)}>
                      {party.name}
                    </button>
                    {party.note ? <small className="block-note">{party.note}</small> : null}
                  </td>
                  <td>
                    <span className={`pill ${party.kind === "client" ? "entree" : "sortie"}`}>
                      {party.kind === "client" ? "Client" : party.kind === "deposant" ? "Déposant" : "Fournisseur"}
                    </span>
                  </td>
                  <td>{party.phone || "-"}</td>
                  <td>{party.address || "-"}</td>
                  <td className="num">
                    <button type="button" className="text-btn" onClick={() => setEditing(party)}>
                      Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <PartyForm
          party={editing}
          onClose={() => setEditing(undefined)}
          movements={movements}
          sales={sales}
          reservations={reservations}
          openReceipt={openReceipt}
        />
      ) : null}
    </div>
  );
}

function stampParty(kind: PartyKind): Party {
  const stamp = nowIso();
  return {
    id: newId(),
    kind,
    name: "",
    phone: "",
    email: "",
    address: "",
    note: "",
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function PartyForm({
  party,
  onClose,
  movements,
  sales,
  reservations,
  openReceipt,
}: {
  party: Party;
  onClose: () => void;
  movements: ReturnType<typeof useInventory>["movements"];
  sales: ReturnType<typeof useInventory>["sales"];
  reservations: ReturnType<typeof useInventory>["reservations"];
  openReceipt: (id: string) => void;
}) {
  const { parties, products } = useInventory();
  // A depositor with pieces stays a depositor: changing the type would make the
  // next deposit create a second card under the same name.
  const lockedDepositor = party.kind === "deposant" && products.some((item) => item.consignment?.partyId === party.id);
  const exists = parties.some((item) => item.id === party.id);
  const [form, setForm] = useState({
    kind: party.kind,
    name: party.name,
    phone: party.phone,
    email: party.email,
    address: party.address,
    note: party.note,
    wishes: party.wishes ?? "",
    identity: party.identity ?? { documentType: "", documentNumber: "", documentDate: "", documentAuthority: "", birth: "" },
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const partyMovements = movements.filter((move) => move.partyId === party.id);
  const partySales = sales.filter((sale) => sale.partyId === party.id);
  const partyReservations = reservations.filter((reservation) => reservation.partyId === party.id);
  const activeReservations = partyReservations.filter((reservation) => reservation.status === "active");

  async function save() {
    const name = form.name.trim();
    if (!name) {
      setError("Le nom est obligatoire.");
      return;
    }
    const normalized = name.replace(/\s+/g, " ").toLocaleLowerCase("fr");
    if (parties.some((item) => item.id !== party.id && item.kind === form.kind && (item.nameNormalized ?? item.name.toLocaleLowerCase("fr")) === normalized)) {
      setError("Une fiche portant ce nom existe déjà.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await db.parties.put({
        ...party,
        kind: form.kind,
        name,
        nameNormalized: normalized,
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        note: form.note.trim(),
        wishes: form.kind === "client" ? form.wishes.trim() : party.wishes,
        identity:
          form.kind !== "client" && Object.values(form.identity).some((value) => value?.trim())
            ? form.identity
            : undefined,
        updatedAt: nowIso(),
      });
      bumpInventory();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossible d’enregistrer cette fiche.");
      setBusy(false);
    }
  }

  async function remove() {
    if (activeReservations.length) {
      setError("Annulez ou convertissez les réservations actives avant de supprimer ce client.");
      return;
    }
    if (lockedDepositor) {
      setError("Ce déposant est lié à des pièces en dépôt-vente et ne peut pas être supprimé.");
      return;
    }
    if (
      !(await confirmAction({
        title: "Supprimer cette fiche",
        text: "Les ventes et achats déjà enregistrés gardent le nom saisi.",
        confirmLabel: "Supprimer",
        danger: true,
      }))
    ) {
      return;
    }
    await db.transaction("rw", db.parties, db.movements, db.sales, async () => {
      await db.parties.delete(party.id);
      await db.movements.where("partyId").equals(party.id).modify({ partyId: undefined });
      await db.sales.where("partyId").equals(party.id).modify({ partyId: undefined });
    });
    bumpInventory();
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={exists ? party.name : "Nouvelle fiche"}
      subtitle="Ces infos apparaissent sur le bon de vente si vous les renseignez."
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="two-col">
          <Field label="Type" hint={lockedDepositor ? "Ce déposant a des pièces en dépôt." : undefined}>
            <select
              disabled={lockedDepositor}
              value={form.kind}
              onChange={(e) => setForm({ ...form, kind: e.target.value as PartyKind })}
            >
              <option value="client">Client</option>
              <option value="fournisseur">Fournisseur</option>
              <option value="deposant">Déposant</option>
            </select>
          </Field>
          <Field label="Nom">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </Field>
        </div>
        <div className="two-col">
          <Field label="Téléphone">
            <input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <input type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
        </div>
        <Field label="Adresse">
          <textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </Field>
        <Field label="Note">
          <textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
        {form.kind === "client" ? (
          <Field
            label="Ce que recherche ce client"
            hint="Une envie par ligne (ex. « buffet chêne », « chaises cannées »). Le tableau de bord vous prévient quand un article correspondant est en stock."
          >
            <textarea
              rows={3}
              value={form.wishes}
              onChange={(e) => setForm({ ...form, wishes: e.target.value })}
              placeholder={"buffet chêne\nmiroir doré"}
            />
          </Field>
        ) : (
          <details className="seller-id" open={Boolean(form.identity.documentNumber)}>
            <summary>Pièce d&apos;identité (vendeur particulier, registre des achats)</summary>
            <div className="two-col">
              <Field label="Nature de la pièce">
                <input value={form.identity.documentType} onChange={(e) => setForm({ ...form, identity: { ...form.identity, documentType: e.target.value } })} />
              </Field>
              <Field label="Numéro">
                <input value={form.identity.documentNumber} onChange={(e) => setForm({ ...form, identity: { ...form.identity, documentNumber: e.target.value } })} />
              </Field>
              <Field label="Délivrée le">
                <input type="date" value={form.identity.documentDate} onChange={(e) => setForm({ ...form, identity: { ...form.identity, documentDate: e.target.value } })} />
              </Field>
              <Field label="Par (autorité)">
                <input value={form.identity.documentAuthority} onChange={(e) => setForm({ ...form, identity: { ...form.identity, documentAuthority: e.target.value } })} />
              </Field>
            </div>
            <Field label="Date et lieu de naissance">
              <input value={form.identity.birth ?? ""} onChange={(e) => setForm({ ...form, identity: { ...form.identity, birth: e.target.value } })} />
            </Field>
          </details>
        )}
        {exists && (partyMovements.length || partyReservations.length) ? (
          <section className="party-history">
            <h3>Historique</h3>
            <div className="history-summary">
              <span>{partySales.filter((sale) => sale.status === "active").length} vente(s)</span>
              <span>{partyReservations.length} réservation(s)</span>
              <strong>
                {money(
                  partyMovements
                    .filter((move) => !move.voidedAt && move.type === "sortie" && move.reason === "vente")
                    .reduce((sum, move) => sum + move.quantity * move.unitPrice, 0),
                )}
              </strong>
            </div>
            <ul>
              {partySales.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8).map((sale) => (
                <li key={sale.id}>
                  <span>{formatDate(sale.date)}</span>
                  <span>Vente {sale.receiptNumber}{sale.status === "voided" ? " · annulée" : ""}</span>
                  <button type="button" className="text-btn" onClick={() => openReceipt(sale.id)}>Bon</button>
                </li>
              ))}
              {partyReservations.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8).map((reservation) => (
                <li key={reservation.id}>
                  <span>{formatDate(reservation.createdAt)}</span>
                  <span>
                    Réservation ·{" "}
                    {reservation.status === "active"
                      ? "Active"
                      : reservation.status === "converted"
                        ? "Vendue"
                        : reservation.status === "expired"
                          ? "Expirée"
                          : "Annulée"}
                  </span>
                  <span>{money(reservation.depositCents / 100)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal-actions">
          {exists ? (
            <Button type="button" variant="ghost" onClick={() => void remove()}>
              Supprimer
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={busy}>Enregistrer</Button>
        </footer>
      </form>
    </Modal>
  );
}
