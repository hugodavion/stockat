"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="page" role="alert">
      <section className="empty">
        <h1>Impossible d’afficher cette page</h1>
        <p>Vos données restent enregistrées sur cet ordinateur. Vous pouvez réessayer.</p>
        <button type="button" className="btn btn-primary" onClick={reset}>
          Réessayer
        </button>
      </section>
    </main>
  );
}
