import { Suspense } from "react";
import { ArticlesView } from "@/components/ArticlesView";

export const metadata = { title: "Articles | Stockat" };

export default function Page() {
  return (
    <Suspense fallback={<div className="page-loading">Chargement des articles...</div>}>
      <ArticlesView />
    </Suspense>
  );
}
