"use client";

import React, { useState } from "react";
import type { StoreProviderDiagnostic } from "@/lib/readiness/store-checks";
import type { StoreSettings } from "@/lib/store/types";
import { ProductsManager } from "@/components/admin/store/ProductsManager";
import { OrdersManager } from "@/components/admin/store/OrdersManager";
import { CouponsManager } from "@/components/admin/store/CouponsManager";
import { StoreSettingsForm } from "@/components/admin/store/StoreSettingsForm";

type TabId = "products" | "orders" | "coupons" | "settings";

type ProvidersMap = {
  mercadoPago: StoreProviderDiagnostic;
  melhorEnvio: StoreProviderDiagnostic;
  storeSecurity: StoreProviderDiagnostic;
};

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "products", label: "Produtos & Variações" },
  { id: "orders", label: "Pedidos & Logística" },
  { id: "coupons", label: "Cupons" },
  { id: "settings", label: "Configurações & Integrações" },
];

export function StoreAdminClient({
  userRole,
  initialSettings,
  initialProviders,
}: {
  workspaceId: string;
  userRole: string;
  initialSettings: StoreSettings;
  initialProviders: ProvidersMap;
}) {
  const [activeTab, setActiveTab] = useState<TabId>("products");
  const canWrite = userRole === "owner" || userRole === "admin";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div role="tablist" aria-label="Seções da gestão da loja" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={selected ? "button button-primary button-small" : "button button-secondary button-small"}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "products" ? <ProductsManager canWrite={canWrite} /> : null}
      {activeTab === "orders" ? <OrdersManager canWrite={canWrite} /> : null}
      {activeTab === "coupons" ? <CouponsManager canWrite={canWrite} /> : null}
      {activeTab === "settings" ? (
        <StoreSettingsForm
          initialSettings={initialSettings}
          initialProviders={initialProviders}
          canWrite={canWrite}
        />
      ) : null}
    </div>
  );
}
