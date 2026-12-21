"use client";

import { useState } from "react";
import { useInventory } from "@/hooks/useInventory";
import { isDesktop } from "@/lib/desktop";
import { isLanClient } from "@/lib/lanClient";
import { useWebSync } from "@/components/WebSyncProvider";
import { ThemeForm } from "@/components/settings/ThemeForm";
import { IdentityForm } from "@/components/settings/IdentityForm";
import { VatForm } from "@/components/settings/VatForm";
import { LabelDefaultsForm } from "@/components/settings/LabelDefaultsForm";
import { CategoriesForm } from "@/components/settings/CategoriesForm";
import { ArticleSettingsForm } from "@/components/settings/ArticleSettingsForm";
import { UpdateCheck } from "@/components/settings/UpdateCheck";
import { DisplayForm } from "@/components/settings/DisplayForm";
import { BackupsPanel } from "@/components/settings/BackupsPanel";
import { LanAccessPanel } from "@/components/settings/LanAccessPanel";
import { WebSyncPanel } from "@/components/settings/WebSyncPanel";

type SettingsTab = "boutique" | "articles" | "apparence" | "sauvegardes" | "web" | "lan" | "maj";

/** Settings are split into tabs so each one fits on screen. */
const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "boutique", label: "Boutique et bon de vente" },
  { id: "articles", label: "Articles et étiquettes" },
  { id: "apparence", label: "Apparence" },
  { id: "sauvegardes", label: "Sauvegardes" },
  { id: "web", label: "Boutique en ligne" },
  { id: "lan", label: "Téléphone et tablette" },
  { id: "maj", label: "Mises à jour" },
];

export function SettingsView() {
  const { settings, products } = useInventory();
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<SettingsTab>("boutique");
  const [desktop] = useState(isDesktop);
  const [lanClient] = useState(isLanClient);
  const { config: webSyncConfig } = useWebSync();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{settings?.businessName || "Stockat"}</p>
          <h1>Réglages</h1>
        </div>
      </header>

      <nav className="settings-tabs" role="tablist" aria-label="Rubriques des réglages">
        {SETTINGS_TABS.filter((item) => {
          if (item.id === "maj" || item.id === "lan") return desktop;
          if (item.id === "web") return desktop || (lanClient && Boolean(webSyncConfig?.enabled));
          return true;
        }).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "on" : ""}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "boutique" ? (
        <div className="settings-grid">
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Identité</h2>
        </div>
        {settings ? <IdentityForm settings={settings} onSaved={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>TVA et bon de vente</h2>
        </div>
        {settings ? <VatForm settings={settings} onSaved={setMessage} /> : null}
      </section>
        </div>
      ) : null}

      {tab === "articles" ? (
        <div className="settings-grid">
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Catégories</h2>
          <span>Ajoutez, renommez ou retirez vos catégories</span>
        </div>
        {settings ? <CategoriesForm settings={settings} products={products} onMessage={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Fiches articles</h2>
          <span>Champs en plus et stock dormant</span>
        </div>
        {settings ? <ArticleSettingsForm settings={settings} onMessage={setMessage} /> : null}
      </section>
      <section className="panel form-narrow">
        <div className="panel-head">
          <h2>Étiquettes prix</h2>
          <span>Format et contenu proposés par défaut</span>
        </div>
        <LabelDefaultsForm onMessage={setMessage} />
      </section>
        </div>
      ) : null}

      {tab === "apparence" ? (
        <div className="settings-grid">
      <section className="panel">
        <div className="panel-head">
          <h2>Affichage</h2>
          <span>Taille du texte et prix visibles en boutique</span>
        </div>
        {settings ? <DisplayForm settings={settings} onMessage={setMessage} /> : null}
      </section>
      <section className="panel span-all">
        <div className="panel-head">
          <h2>Couleurs</h2>
          <span>Thèmes conçus pour rester lisibles</span>
        </div>
        {settings ? (
          <ThemeForm settings={settings} onSaved={() => setMessage("Thème enregistré.")} />
        ) : null}
      </section>
        </div>
      ) : null}

      {tab === "sauvegardes" ? (
        <div className="settings-grid">
      <BackupsPanel desktop={desktop} onMessage={setMessage} />
        </div>
      ) : null}

      {tab === "web" && (desktop || (lanClient && Boolean(webSyncConfig?.enabled))) ? (
        <div className="settings-grid">
          <WebSyncPanel onMessage={setMessage} restricted={lanClient} />
        </div>
      ) : null}

      {tab === "lan" && desktop ? (
        <div className="settings-grid">
          <LanAccessPanel onMessage={setMessage} />
        </div>
      ) : null}

      {tab === "maj" ? (
        <div className="settings-grid">
      {desktop ? (
        <section className="panel form-narrow">
          <div className="panel-head">
            <h2>Mises à jour</h2>
            <span>Version {process.env.NEXT_PUBLIC_APP_VERSION ?? ""}</span>
          </div>
          <UpdateCheck />
        </section>
      ) : null}
        </div>
      ) : null}

      {message ? <p className="toast" role="status" aria-live="polite">{message}</p> : null}

      <p className="footnote">
        Stockat {process.env.NEXT_PUBLIC_APP_VERSION ?? ""} · Vos données restent sur cet ordinateur. Les mises à jour du logiciel ne touchent pas à vos données.
      </p>
    </div>
  );
}
