"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Badge, SectionHeading } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toaster";
import { formatBRL } from "@/lib/commerce/pricing";
import { AdminModal } from "./AdminModal";
import { parseBRLToCents } from "./money";

type CouponRow = {
  id: string;
  code: string;
  description: string | null;
  discount_type: string;
  discount_value: number;
  min_order_cents: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
};

export function CouponsManager({ canWrite }: { canWrite: boolean }) {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValueInput, setDiscountValueInput] = useState("10");
  const [minOrderBrl, setMinOrderBrl] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<CouponRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/store/coupons", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Falha ao carregar cupons.");
        return;
      }
      setCoupons(Array.isArray(data.coupons) ? data.coupons : []);
    } catch {
      setError("Erro de rede ao carregar cupons.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCoupons();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCoupons]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const discountValue =
      discountType === "percent"
        ? Number.parseInt(discountValueInput, 10)
        : parseBRLToCents(discountValueInput);

    if (!discountValue || discountValue <= 0) {
      toast("Informe um valor de desconto válido.", "error");
      return;
    }

    const minOrderCents = minOrderBrl.trim() ? (parseBRLToCents(minOrderBrl) ?? 0) : 0;

    setCreating(true);
    try {
      const res = await fetch("/api/admin/store/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          discount_type: discountType,
          discount_value: discountValue,
          min_order_cents: minOrderCents,
          max_uses: maxUses.trim() ? Number.parseInt(maxUses, 10) : null,
          description: description.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Não foi possível criar o cupom.", "error");
        return;
      }
      toast(`Cupom ${data.coupon.code} criado e disponível no checkout.`, "ok");
      setCode("");
      setDescription("");
      setMaxUses("");
      await loadCoupons();
    } catch {
      toast("Erro de rede ao criar cupom.", "error");
    } finally {
      setCreating(false);
    }
  };

  const handleToggle = async (c: CouponRow) => {
    try {
      const res = await fetch("/api/admin/store/coupons", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: c.id, active: !c.active }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao alterar cupom.", "error");
        return;
      }
      toast(`Cupom ${c.code} ${!c.active ? "ativado" : "desativado"}.`, "ok");
      await loadCoupons();
    } catch {
      toast("Erro de rede ao atualizar cupom.", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/store/coupons?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data?.error || "Falha ao excluir cupom.", "error");
        return;
      }
      toast(`Cupom ${deleteTarget.code} removido.`, "ok");
      setDeleteTarget(null);
      await loadCoupons();
    } catch {
      toast("Erro de rede ao excluir cupom.", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      {canWrite ? (
        <section className="panel" aria-labelledby="novo-cupom-titulo">
          <SectionHeading id="novo-cupom-titulo" title="Criar cupom promocional" />
          <form onSubmit={handleCreate} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px", alignItems: "end" }}>
            <label className="field">
              <span>Código *</span>
              <input
                required
                placeholder="BEMVINDO10"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </label>
            <label className="field">
              <span>Tipo</span>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percent" | "fixed")}
              >
                <option value="percent">Percentual (%)</option>
                <option value="fixed">Valor fixo (R$)</option>
              </select>
            </label>
            <label className="field">
              <span>{discountType === "percent" ? "Desconto (%)" : "Desconto (R$)"}</span>
              <input
                required
                placeholder={discountType === "percent" ? "10" : "25,00"}
                value={discountValueInput}
                onChange={(e) => setDiscountValueInput(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Pedido mínimo (R$)</span>
              <input placeholder="0,00" value={minOrderBrl} onChange={(e) => setMinOrderBrl(e.target.value)} />
            </label>
            <label className="field">
              <span>Limite de usos</span>
              <input type="number" min={1} placeholder="Ilimitado" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
            </label>
            <label className="field">
              <span>Descrição</span>
              <input placeholder="Campanha..." value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <button type="submit" className="button button-primary" disabled={creating}>
              {creating ? "Criando..." : "Criar cupom"}
            </button>
          </form>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="lista-cupons-titulo">
        <SectionHeading id="lista-cupons-titulo" title="Cupons cadastrados" />
        {error ? (
          <div className="feedback feedback-error" role="alert" style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{error}</span>
            <button type="button" className="button button-secondary button-small" onClick={() => void loadCoupons()}>
              Tentar novamente
            </button>
          </div>
        ) : null}

        {loading ? (
          <p className="row-meta">Carregando cupons...</p>
        ) : coupons.length === 0 ? (
          <div className="empty">
            <p className="empty-title">Nenhum cupom cadastrado</p>
            <p>Crie cupons acima para aplicar descontos validados no checkout da loja.</p>
          </div>
        ) : (
          <ul className="rows">
            {coupons.map((c) => (
              <li key={c.id} className="row">
                <div className="row-main">
                  <p className="row-title">
                    <code>{c.code}</code>{" "}
                    <Badge tone={c.active ? "ok" : "neutral"}>{c.active ? "Ativo" : "Inativo"}</Badge>
                  </p>
                  <p className="row-meta">
                    {c.discount_type === "percent" ? `${c.discount_value}% OFF` : `${formatBRL(c.discount_value)} OFF`}
                    {c.min_order_cents > 0 ? ` · Mínimo ${formatBRL(c.min_order_cents)}` : ""} · Usos: {c.used_count}
                    {c.max_uses ? `/${c.max_uses}` : ""}
                    {c.description ? ` · ${c.description}` : ""}
                  </p>
                </div>
                {canWrite ? (
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button type="button" className="button button-secondary button-small" onClick={() => void handleToggle(c)}>
                      {c.active ? "Desativar" : "Ativar"}
                    </button>
                    <button type="button" className="button button-secondary button-small" onClick={() => setDeleteTarget(c)}>
                      Excluir
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminModal
        open={Boolean(deleteTarget)}
        title="Confirmar exclusão de cupom"
        description="Esta ação remove o cupom do checkout imediatamente e fica registrada na trilha de auditoria."
        onClose={() => setDeleteTarget(null)}
        maxWidth={460}
      >
        <p style={{ marginBottom: "16px" }}>
          Deseja excluir permanentemente o cupom <strong>{deleteTarget?.code}</strong>?
        </p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
          <button type="button" className="button button-secondary" onClick={() => setDeleteTarget(null)}>
            Cancelar
          </button>
          <button type="button" className="button button-primary" disabled={deleting} onClick={() => void handleConfirmDelete()}>
            {deleting ? "Excluindo..." : "Confirmar exclusão"}
          </button>
        </div>
      </AdminModal>
    </div>
  );
}
