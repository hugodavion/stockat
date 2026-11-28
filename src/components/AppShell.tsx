"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { AdjustForm } from "@/components/AdjustForm";
import { InventoryProvider, useInventoryContext } from "@/components/InventoryProvider";
import { ConfirmHost } from "@/components/ConfirmHost";
import { DesktopBackup } from "@/components/DesktopBackup";
import { MovementForm } from "@/components/MovementForm";
import { Onboarding } from "@/components/Onboarding";
import { ProductForm } from "@/components/ProductForm";
import { ReceiptPrint } from "@/components/ReceiptPrint";
import { ReservationForm } from "@/components/ReservationForm";
import { RestorationForm } from "@/components/RestorationForm";
import { SaleForm } from "@/components/SaleForm";
import { InventorySessionForm } from "@/components/InventorySessionForm";
import { LabelsPrint } from "@/components/LabelsPrint";
import { PhotoPhone } from "@/components/PhotoPhone";
import { AssistantPanel } from "@/components/AssistantPanel";
import { UpdateBanner } from "@/components/UpdateBanner";
import { Button } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";

const LINKS = [
  { href: "/", label: "Tableau de bord" },
  { href: "/articles", label: "Articles" },
  { href: "/reservations", label: "Réservations" },
  { href: "/mouvements", label: "Journal" },
  { href: "/clients", label: "Clients et fournisseurs" },
  { href: "/ca", label: "Chiffre d'affaires" },
  { href: "/parametres", label: "Réglages" },
];

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { settings, ready, stats, bootError } = useInventory();
  const { openMovement } = useInventoryContext();

  useEffect(() => {
    document.documentElement.dataset.theme = settings?.theme ?? "terre";
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [settings?.theme]);

  if (!ready) {
    return (
      <div className="boot" role="status" aria-live="polite" aria-busy="true">
        Ouverture du registre...
      </div>
    );
  }

  if (bootError && !settings) {
    return (
      <div className="boot">
        <p>{bootError}</p>
        <Button onClick={() => window.location.reload()}>Réessayer</Button>
      </div>
    );
  }

  if (!settings || settings.onboarded === 0) {
    return <Onboarding onDone={() => window.location.reload()} />;
  }

  return (
    <div className="app-frame">
      <a className="skip-link" href="#contenu-principal">
        Aller au contenu principal
      </a>
      <DesktopBackup settings={settings} ready={ready} />
      <aside className="sider">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <div>
            <strong>Stockat</strong>
            <em>{settings?.businessName || "Stock & ventes"}</em>
          </div>
        </div>
        <nav>
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={pathname === link.href ? "active" : ""}
              aria-current={pathname === link.href ? "page" : undefined}
            >
              {link.label}
              {link.href === "/articles" && stats.alertCount > 0 ? (
                <b>{stats.alertCount}</b>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="sider-foot">
          <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
            Vendre
          </Button>
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
          <p>Ou écrivez dans « Par écrit », en bas à droite.</p>
        </div>
      </aside>
      <main className="main" id="contenu-principal" tabIndex={-1}>
        <UpdateBanner />
        {children}
      </main>
      <ProductForm />
      <MovementForm />
      <SaleForm />
      <ReservationForm />
      <RestorationForm />
      <InventorySessionForm />
      <AdjustForm />
      <ReceiptPrint />
      <LabelsPrint />
      <PhotoPhone />
      <AssistantPanel />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <InventoryProvider>
      <ConfirmHost />
      <ShellInner>{children}</ShellInner>
    </InventoryProvider>
  );
}
