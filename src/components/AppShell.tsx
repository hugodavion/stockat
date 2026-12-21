"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { findByCode } from "@/lib/barcode";
import { zoomFactor } from "@/lib/textSize";
import { AdjustForm } from "@/components/AdjustForm";
import { InventoryProvider, useInventoryContext } from "@/components/InventoryProvider";
import { ConfirmHost } from "@/components/ConfirmHost";
import { DesktopBackup } from "@/components/DesktopBackup";
import { ExternalCopyReminder } from "@/components/ExternalCopy";
import { LotPurchaseForm } from "@/components/LotPurchaseForm";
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
import { UpdateBanner } from "@/components/UpdateBanner";
import { WebSyncBanner, WebSyncSiderButton } from "@/components/WebSyncBanner";
import { WebSyncProvider } from "@/components/WebSyncProvider";
import { LanHostBridge } from "@/components/LanHostBridge";
import { LanInstallHint } from "@/components/LanInstallHint";
import { bumpLanRefresh, isLanClient, lanLogout } from "@/lib/lanClient";
import { Button } from "@/components/ui";
import { useInventory } from "@/hooks/useInventory";
import { applySavedTheme } from "@/lib/applyTheme";

const LINKS = [
  { href: "/", label: "Tableau de bord" },
  { href: "/articles", label: "Articles" },
  { href: "/reservations", label: "Réservations" },
  { href: "/mouvements", label: "Journal" },
  { href: "/clients", label: "Clients et fournisseurs" },
  { href: "/registre", label: "Registre des achats" },
  { href: "/ca", label: "Chiffre d'affaires" },
  { href: "/depot-vente", label: "Dépôt-vente" },
  { href: "/parametres", label: "Réglages" },
];

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { settings, ready, stats, bootError, rows, lanDisconnected } = useInventory();
  const { openMovement } = useInventoryContext();
  const [scanError, setScanError] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lanClient] = useState(isLanClient);

  // Douchette (facultative) : elle tape tres vite la reference puis Entree.
  // Si aucun champ n'est en cours de saisie et aucune fenetre ouverte, on
  // ouvre la vente de l'article. Sans douchette, rien ne change.
  useEffect(() => {
    let buffer = "";
    let last = 0;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const busy =
        target?.closest("input, textarea, select, [contenteditable='true']") || document.querySelector("[aria-modal='true']");
      if (busy || event.ctrlKey || event.altKey || event.metaKey) {
        buffer = "";
        return;
      }
      const now = performance.now();
      if (now - last > 80) buffer = "";
      last = now;
      if (event.key === "Enter") {
        const code = buffer;
        buffer = "";
        if (code.length < 3) return;
        const found = findByCode(code, rows);
        if (found) {
          setScanError("");
          openMovement({ type: "sortie", reason: "vente", productId: found.id });
        } else {
          setScanError(`Code scanné inconnu : « ${code} ».`);
        }
        return;
      }
      if (event.key.length === 1) buffer += event.key;
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rows, openMovement]);

  // Text size: Electron zooms the whole window; in a browser, CSS zoom does the same.
  useEffect(() => {
    const factor = zoomFactor(settings?.textSize);
    if (window.stockat?.setZoom) {
      void window.stockat.setZoom(factor).catch(() => undefined);
    } else {
      document.documentElement.style.setProperty("zoom", factor === 1 ? "" : String(factor));
    }
  }, [settings?.textSize]);

  const customColors = settings?.customColors;
  useEffect(() => {
    applySavedTheme(settings?.theme ?? "terre", customColors);
  }, [settings?.theme, customColors]);

  if (!ready) {
    return (
      <div className="boot" role="status" aria-live="polite" aria-busy="true">
        Ouverture de Stockat…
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
      {/* Weekly copy on a USB key (the first-launch screen returned above). */}
      <ExternalCopyReminder ready={ready} hasData={rows.length > 0} />
      <aside className={`sider${mobileMenuOpen ? " menu-open" : ""}`}>
        <div className="sider-top">
          <div className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon.svg" alt="" aria-hidden="true" className="mark" />
            <div>
              <strong>Stockat</strong>
              <em>{settings?.businessName || "Stock & ventes"}</em>
            </div>
          </div>
          <div className="mobile-quick-actions">
            <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
              Vendre
            </Button>
            <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
              Achat
            </Button>
            <button
              type="button"
              className="mobile-menu-btn"
              aria-expanded={mobileMenuOpen}
              aria-label="Menu"
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? "Fermer" : "Menu"}
            </button>
          </div>
        </div>
        <nav>
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={pathname === link.href ? "active" : ""}
              aria-current={pathname === link.href ? "page" : undefined}
              onClick={() => setMobileMenuOpen(false)}
            >
              {link.label}
              {link.href === "/articles" && stats.alertCount > 0 ? (
                <b
                  title={`${stats.alertCount} article${stats.alertCount > 1 ? "s" : ""} en stock bas`}
                  aria-label={`${stats.alertCount} article${stats.alertCount > 1 ? "s" : ""} en stock bas`}
                >
                  {stats.alertCount}
                </b>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="sider-foot">
          {lanClient ? (
            <p className="lan-status-pill" role="status">
              {lanDisconnected ? "Hors ligne (PC inaccessible)" : "Connecté à l’ordinateur"}
            </p>
          ) : null}
          <WebSyncSiderButton />
          <Button variant="exit" onClick={() => openMovement({ type: "sortie", reason: "vente" })}>
            Vendre
          </Button>
          <Button variant="entry" onClick={() => openMovement({ type: "entree", reason: "achat" })}>
            Achat
          </Button>
          {lanClient ? (
            <Button type="button" variant="ghost" onClick={() => void lanLogout()}>
              Déconnecter cet appareil
            </Button>
          ) : null}
        </div>
      </aside>
      <main className="main" id="contenu-principal" tabIndex={-1}>
        <UpdateBanner />
        <WebSyncBanner />
        <LanInstallHint />
        {lanClient && lanDisconnected ? (
          <div className="toast" role="alert">
            <span>L’ordinateur ne répond plus — vérifiez que Stockat est ouvert sur le PC.</span>{" "}
            <Button type="button" variant="ghost" onClick={() => bumpLanRefresh()}>
              Réessayer
            </Button>
          </div>
        ) : null}
        {scanError ? (
          <p className="toast" role="alert" onClick={() => setScanError("")}>
            {scanError}
          </p>
        ) : null}
        {children}
      </main>
      <ProductForm />
      <MovementForm />
      <LotPurchaseForm />
      <SaleForm />
      <ReservationForm />
      <RestorationForm />
      <InventorySessionForm />
      <AdjustForm />
      <ReceiptPrint />
      <LabelsPrint />
      <PhotoPhone />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <InventoryProvider>
      <WebSyncProvider>
        <LanHostBridge />
        <ConfirmHost />
        <ShellInner>{children}</ShellInner>
      </WebSyncProvider>
    </InventoryProvider>
  );
}
