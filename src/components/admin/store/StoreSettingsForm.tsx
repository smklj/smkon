"use client";

import React, { useState } from "react";
import { Badge, SectionHeading } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toaster";
import type { StoreProviderDiagnostic } from "@/lib/readiness/store-checks";
import type { StoreCategoryNav, StoreSettings } from "@/lib/store/types";
import { centsToBRLInput, parseBRLToCents } from "./money";

type ProvidersMap = {
  mercadoPago: StoreProviderDiagnostic;
  melhorEnvio: StoreProviderDiagnostic;
  storeSecurity: StoreProviderDiagnostic;
};

export function StoreSettingsForm({
  initialSettings,
  initialProviders,
  canWrite,
}: {
  initialSettings: StoreSettings;
  initialProviders: ProvidersMap;
  canWrite: boolean;
}) {
  const [storeName, setStoreName] = useState(initialSettings.store_name);
  const [storeTagline, setStoreTagline] = useState(initialSettings.store_tagline);
  const [isStoreActive, setIsStoreActive] = useState(initialSettings.is_store_active);
  const [originCep, setOriginCep] = useState(initialSettings.shipping_origin_cep);
  const [freeShippingBrl, setFreeShippingBrl] = useState(centsToBRLInput(initialSettings.free_shipping_min_cents));
  const [maxInstallments, setMaxInstallments] = useState(
    initialSettings.payment_terms.maxInterestFreeInstallments
      ? String(initialSettings.payment_terms.maxInterestFreeInstallments)
      : "",
  );
  const [minInstallmentBrl, setMinInstallmentBrl] = useState(
    centsToBRLInput(initialSettings.payment_terms.minInstallmentCents),
  );
  const [supportEmail, setSupportEmail] = useState(initialSettings.support_email ?? "");
  const [supportWhatsapp, setSupportWhatsapp] = useState(initialSettings.support_whatsapp ?? "");
  const [supportHours, setSupportHours] = useState(initialSettings.support_hours_label ?? "");
  const [announcementEnabled, setAnnouncementEnabled] = useState(Boolean(initialSettings.announcement_bar?.enabled));
  const [announcementText, setAnnouncementText] = useState(initialSettings.announcement_bar?.text ?? "");
  const [announcementLink, setAnnouncementLink] = useState(initialSettings.announcement_bar?.link ?? "");

  const [legalName, setLegalName] = useState(initialSettings.legal_business_name ?? "");
  const [legalDoc, setLegalDoc] = useState(initialSettings.legal_document ?? "");
  const [legalAddress, setLegalAddress] = useState(initialSettings.legal_address ?? "");

  const [categories, setCategories] = useState<StoreCategoryNav[]>(initialSettings.categories_nav ?? []);
  const [newCatName, setNewCatName] = useState("");
  const [newCatSlug, setNewCatSlug] = useState("");

  const [providers, setProviders] = useState<ProvidersMap>(initialProviders);
  const [saving, setSaving] = useState(false);

  const addCategory = () => {
    const name = newCatName.trim();
    const slug = (newCatSlug.trim() || name)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!name || !slug) return;
    if (categories.some((c) => c.slug === slug)) {
      toast("Já existe uma categoria com este slug.", "error");
      return;
    }
    setCategories([...categories, { id: `cat-${slug}`, name, slug }]);
    setNewCatName("");
    setNewCatSlug("");
  };

  const removeCategory = (slug: string) => {
    setCategories(categories.filter((c) => c.slug !== slug));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;

    const freeShippingCents = freeShippingBrl.trim() ? parseBRLToCents(freeShippingBrl) : null;
    if (freeShippingBrl.trim() && freeShippingCents === null) {
      toast("Valor mínimo de frete grátis inválido.", "error");
      return;
    }

    const minInstCents = parseBRLToCents(minInstallmentBrl) ?? 500;
    const maxInst = maxInstallments.trim() ? Number.parseInt(maxInstallments, 10) : null;

    setSaving(true);
    try {
      const res = await fetch("/api/admin/store/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_name: storeName.trim(),
          store_tagline: storeTagline.trim(),
          is_store_active: isStoreActive,
          shipping_origin_cep: originCep.replace(/\D/g, ""),
          free_shipping_min_cents: freeShippingCents,
          max_interest_free_installments: maxInst,
          min_installment_cents: minInstCents,
          support_email: supportEmail.trim() || null,
          support_whatsapp: supportWhatsapp.trim() || null,
          support_hours_label: supportHours.trim() || null,
          announcement_bar: {
            enabled: announcementEnabled,
            text: announcementText.trim(),
            ...(announcementLink.trim() ? { link: announcementLink.trim() } : {}),
          },
          categories_nav: categories,
          legal_business_name: legalName.trim() || null,
          legal_document: legalDoc.trim() || null,
          legal_address: legalAddress.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao salvar configurações.", "error");
        return;
      }
      if (data.providers) setProviders(data.providers);
      toast("Configurações salvas e vitrine revalidada com sucesso.", "ok");
    } catch {
      toast("Erro de rede ao salvar configurações.", "error");
    } finally {
      setSaving(false);
    }
  };

  const providerList = [providers.mercadoPago, providers.melhorEnvio, providers.storeSecurity];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <section className="panel" aria-labelledby="provedores-reais-titulo">
        <SectionHeading
          id="provedores-reais-titulo"
          title="Diagnóstico real das integrações"
          aside={<span className="muted">lido diretamente das variáveis do servidor</span>}
        />
        <ul className="rows">
          {providerList.map((p) => (
            <li key={p.provider} className="row">
              <div className="row-main">
                <p className="row-title">{p.title}</p>
                <p className="row-meta">{p.detail}</p>
                {p.missing.length > 0 ? (
                  <p className="row-meta">
                    Variáveis pendentes: {p.missing.map((v) => <code key={v} style={{ marginRight: "6px" }}>{v}</code>)}
                  </p>
                ) : null}
              </div>
              <Badge tone={p.tone}>{p.label}</Badge>
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={handleSubmit} className="panel" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        <SectionHeading id="config-loja-titulo" title="Identidade, Logística, Pagamento e Dados Legais" />

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
          <label className="field">
            <span>Nome da loja *</span>
            <input required value={storeName} onChange={(e) => setStoreName(e.target.value)} disabled={!canWrite} />
          </label>
          <label className="field">
            <span>Subtítulo / Slogan</span>
            <input value={storeTagline} onChange={(e) => setStoreTagline(e.target.value)} disabled={!canWrite} />
          </label>
          <label className="field">
            <span>CEP de origem (8 dígitos) *</span>
            <input required value={originCep} onChange={(e) => setOriginCep(e.target.value)} disabled={!canWrite} />
          </label>
          <label className="field">
            <span>Frete grátis acima de (R$, vazio = desativado)</span>
            <input placeholder="Ex.: 299,00" value={freeShippingBrl} onChange={(e) => setFreeShippingBrl(e.target.value)} disabled={!canWrite} />
          </label>
          <label className="field">
            <span>Parcelamento sem juros (2 a 24, vazio = não anunciar)</span>
            <input type="number" min={2} max={24} placeholder="Ex.: 6" value={maxInstallments} onChange={(e) => setMaxInstallments(e.target.value)} disabled={!canWrite} />
          </label>
          <label className="field">
            <span>Parcela mínima (R$)</span>
            <input placeholder="5,00" value={minInstallmentBrl} onChange={(e) => setMinInstallmentBrl(e.target.value)} disabled={!canWrite} />
          </label>
        </div>

        <label style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
          <input type="checkbox" checked={isStoreActive} onChange={(e) => setIsStoreActive(e.target.checked)} disabled={!canWrite} />
          Loja ativa para receber pedidos
        </label>

        <fieldset style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "12px" }}>
          <legend style={{ padding: "0 6px", fontSize: "0.85rem" }}>Barra de aviso da vitrine</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
            <label style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
              <input type="checkbox" checked={announcementEnabled} onChange={(e) => setAnnouncementEnabled(e.target.checked)} disabled={!canWrite} />
              Exibir barra de aviso no topo
            </label>
            <label className="field">
              <span>Texto da barra</span>
              <input value={announcementText} onChange={(e) => setAnnouncementText(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>Link opcional (/loja/produtos ou https://)</span>
              <input value={announcementLink} onChange={(e) => setAnnouncementLink(e.target.value)} disabled={!canWrite} />
            </label>
          </div>
        </fieldset>

        <fieldset style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "12px" }}>
          <legend style={{ padding: "0 6px", fontSize: "0.85rem" }}>Categorias da navegação (Cabeçalho e Rodapé)</legend>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "10px" }}>
            {categories.map((cat) => (
              <span key={cat.slug} style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "4px 10px", border: "1px solid var(--border)", borderRadius: "999px", fontSize: "0.85rem" }}>
                {cat.name} (<code>{cat.slug}</code>)
                {canWrite ? (
                  <button type="button" onClick={() => removeCategory(cat.slug)} aria-label={`Remover ${cat.name}`} style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}>
                    ×
                  </button>
                ) : null}
              </span>
            ))}
          </div>
          {canWrite ? (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input placeholder="Nome da categoria" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} />
              <input placeholder="slug-opcional" value={newCatSlug} onChange={(e) => setNewCatSlug(e.target.value)} />
              <button type="button" className="button button-secondary button-small" onClick={addCategory}>
                + Adicionar categoria
              </button>
            </div>
          ) : null}
        </fieldset>

        <fieldset style={{ border: "1px solid var(--border)", borderRadius: "8px", padding: "12px" }}>
          <legend style={{ padding: "0 6px", fontSize: "0.85rem" }}>Atendimento e Dados Legais (Decreto 7.962/2013)</legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
            <label className="field">
              <span>E-mail de atendimento</span>
              <input type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>WhatsApp (DDI+DDD+Número)</span>
              <input placeholder="5511999999999" value={supportWhatsapp} onChange={(e) => setSupportWhatsapp(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>Horário de atendimento exibido</span>
              <input placeholder="Seg a Sex, 09h às 18h (Brasília)" value={supportHours} onChange={(e) => setSupportHours(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>Razão social / Nome empresarial</span>
              <input value={legalName} onChange={(e) => setLegalName(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>CNPJ / CPF</span>
              <input value={legalDoc} onChange={(e) => setLegalDoc(e.target.value)} disabled={!canWrite} />
            </label>
            <label className="field">
              <span>Endereço físico</span>
              <input value={legalAddress} onChange={(e) => setLegalAddress(e.target.value)} disabled={!canWrite} />
            </label>
          </div>
        </fieldset>

        {canWrite ? (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? "Salvando..." : "Salvar configurações da loja"}
            </button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
