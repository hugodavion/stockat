"use client";

import { useEffect, useState } from "react";
import { forgetPhoto, loadPhoto, rememberPhoto } from "@/lib/photos";
import { Button, Modal } from "@/components/ui";
import { bumpInventory, db } from "@/lib/db";
import { isDesktop, type PhotoLanSession } from "@/lib/desktop";
import { newId, nowIso } from "@/lib/format";
import { compressImage } from "@/lib/image";

export function openPhotoPhone() {
  window.dispatchEvent(new Event("stockat:open-photo-phone"));
}

export function PhotoPhone() {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<PhotoLanSession | null>(null);
  const [qr, setQr] = useState<{ url: string; image: string } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [desktop] = useState(isDesktop);

  useEffect(() => {
    if (!window.stockat?.onPhotoLanRequest) return;
    return window.stockat.onPhotoLanRequest(async (request) => {
      if (request.channel === "list") {
        const products = await db.products.toArray();
        return products
          .filter((product) => product.archived !== 1)
          .map((product) => ({
            id: product.id,
            reference: product.reference,
            name: product.name,
            hasPhoto: Boolean(product.photoIds?.length || product.photo),
          }));
      }
      const id = request.payload?.id;
      if (!id) throw new Error("Article introuvable.");
      if (request.channel === "photo") {
        const product = await db.products.get(id);
        if (!product || product.archived === 1) return null;
        const mainId = product.photoIds?.[0];
        return mainId ? await loadPhoto(mainId) : product.photo;
      }
      if (request.channel === "save") {
        const product = await db.products.get(id);
        if (!product || product.archived === 1) throw new Error("Article introuvable.");
        const type = request.payload?.type;
        const data = request.payload?.data;
        if ((type !== "image/jpeg" && type !== "image/png" && type !== "image/webp") || !data) {
          throw new Error("Photo illisible.");
        }
        if (data.length > 16_000_000) throw new Error("La photo dépasse 12 Mo.");
        const binary = atob(data);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        const photo = await compressImage(new File([bytes], "photo.jpg", { type }));
        // Remplace la photo principale, garde les autres photos de la galerie.
        const photoId = newId();
        const previous = product.photoIds ?? [];
        await db.transaction("rw", db.products, db.photos, async () => {
          await db.photos.put({ id: photoId, productId: product.id, dataUrl: photo, createdAt: nowIso() });
          if (previous[0]) await db.photos.delete(previous[0]);
          await db.products.update(product.id, { photo: null, photoIds: [photoId, ...previous.slice(1)], updatedAt: nowIso() });
        });
        if (previous[0]) forgetPhoto(previous[0]);
        rememberPhoto(photoId, photo);
        bumpInventory();
        return { reference: product.reference, name: product.name };
      }
      throw new Error("Demande inconnue.");
    });
  }, []);

  useEffect(() => {
    if (!window.stockat?.onPhotoLanSaved) return;
    return window.stockat.onPhotoLanSaved((payload) => {
      setMessage(`Photo enregistrée pour ${payload.reference || payload.name}.`);
    });
  }, []);

  const url = session?.urls[0] ?? "";
  const qrImage = qr?.url === url ? qr.image : "";

  useEffect(() => {
    const openPanel = () => {
      setOpen(true);
      setError("");
      void window.stockat?.photoLanStart?.()
        .then(setSession)
        .catch((cause: unknown) => {
          setError(cause instanceof Error ? cause.message : "Impossible d’ouvrir la page téléphone.");
        });
    };
    window.addEventListener("stockat:open-photo-phone", openPanel);
    return () => window.removeEventListener("stockat:open-photo-phone", openPanel);
  }, []);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    void import("qrcode")
      .then(async (QR) => {
        const image = await QR.toDataURL(url, { margin: 1, width: 280, errorCorrectionLevel: "M" });
        if (!cancelled) setQr({ url, image });
      })
      .catch(() => {
        if (!cancelled) setError("Le QR code n’a pas pu être affiché. Utilisez le lien ci-dessous.");
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  async function stop() {
    await window.stockat?.photoLanStop?.();
    setSession(null);
    setQr(null);
    setOpen(false);
  }

  if (!desktop) return null;

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Photo depuis le téléphone"
      subtitle="Stockat doit rester ouvert. Le téléphone et cet ordinateur doivent être sur le même Wi-Fi."
    >
      <div className="form-stack">
        <p>
          La page sert uniquement à envoyer une photo. Elle remplace celle de la fiche, sur cet ordinateur.
          Couper la liaison ferme la page du téléphone.
        </p>
        {session?.urls.length ? (
          <>
            {qrImage ? <img className="photo-phone-qr" src={qrImage} alt="QR code de la page téléphone" /> : null}
            <p className="photo-phone-code">Code {session.code}</p>
            <p className="photo-phone-url">{session.urls[0]}</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                void navigator.clipboard.writeText(session.urls[0]).catch(() => {
                  setError("Le lien n’a pas pu être copié.");
                });
              }}
            >
              Copier le lien
            </Button>
            {session.urls.length > 1 ? (
              <ul className="photo-phone-urls">
                {session.urls.slice(1).map((address) => <li key={address}>{address}</li>)}
              </ul>
            ) : null}
            <p>
              Si Windows demande d’autoriser Stockat sur les réseaux privés, acceptez. Sinon le téléphone
              ne trouvera pas la page.
            </p>
          </>
        ) : session ? (
          <p>Aucun Wi-Fi détecté. Connectez l’ordinateur au réseau de la boutique, puis rouvrez cette liaison.</p>
        ) : null}
        {message ? <p role="status">{message}</p> : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
        <footer className="modal-actions">
          <Button type="button" variant="ghost" onClick={() => void stop()}>Couper la liaison</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Garder ouvert</Button>
        </footer>
      </div>
    </Modal>
  );
}
