"use client";

import { MAX_PHOTOS } from "@/lib/photos";
import type { Dispatch, SetStateAction } from "react";
import type { FormPhoto } from "@/components/product/productFormState";

/** Photos of the article: main photo, thumbnails, add and remove. */
export function PhotoField({
  photos,
  setPhotos,
  onPhotos,
  makeMain,
}: {
  photos: FormPhoto[];
  setPhotos: Dispatch<SetStateAction<FormPhoto[]>>;
  onPhotos: (files: FileList | null | undefined) => Promise<void>;
  makeMain: (id: string) => void;
}) {
  return (
    <div className="photo-field">
      {photos[0] ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photos[0].dataUrl} alt="" className="photo-preview" />
      ) : (
        <div className="photo-placeholder">Pas de photo</div>
      )}
      {photos.length > 1 ? (
        <ul className="photo-thumbs" aria-label="Autres photos">
          {photos.slice(1).map((photo, index) => (
            <li key={photo.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.dataUrl} alt={`Photo ${index + 2}`} />
              <span className="photo-thumb-actions">
                <button type="button" className="text-btn" onClick={() => makeMain(photo.id)}>
                  Principale
                </button>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setPhotos((current) => current.filter((item) => item.id !== photo.id))}
                >
                  Retirer
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {photos.length < MAX_PHOTOS ? (
        <label className="btn btn-secondary photo-btn">
          {photos.length ? "Ajouter des photos" : "Ajouter une photo"}
          <input
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              void onPhotos(event.target.files);
              event.target.value = "";
            }}
          />
        </label>
      ) : null}
      {photos[0] ? (
        <button type="button" className="text-btn" onClick={() => setPhotos((current) => current.slice(1))}>
          Retirer la photo principale
        </button>
      ) : null}
      <small className="muted">
        {photos.length}/{MAX_PHOTOS} photos
      </small>
    </div>
  );
}
