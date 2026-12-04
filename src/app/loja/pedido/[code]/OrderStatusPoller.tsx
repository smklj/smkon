"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IconRefresh } from "@/components/store/StoreIcons";

export function OrderStatusPoller({
  orderCode,
  initialPaymentStatus,
}: {
  orderCode: string;
  initialPaymentStatus: string;
}) {
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const checkStatus = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true);
      try {
        const res = await fetch(`/api/store/orders/${encodeURIComponent(orderCode)}?mode=status`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          const newPaymentStatus = data?.order?.payment_status;
          const newStatus = data?.order?.status;
          setLastCheckedAt(
            new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          );
          if (
            (newPaymentStatus && newPaymentStatus !== initialPaymentStatus) ||
            newStatus === "paid" ||
            newStatus === "payment_confirmed"
          ) {
            router.refresh();
          }
        }
      } catch {
        // Ignora falhas transitórias de rede durante polling
      } finally {
        if (manual) setChecking(false);
      }
    },
    [orderCode, initialPaymentStatus, router],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      void checkStatus(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [checkStatus]);

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: "0.75rem",
        flexWrap: "wrap",
        padding: "0.85rem 1.15rem",
        borderRadius: "12px",
        background: "#ffffff",
        border: "1px solid rgba(9, 9, 11, 0.08)",
        marginBottom: "1.25rem",
        fontSize: "0.83rem",
        color: "#52525b",
      }}
    >
      <span>
        Verificação automática de pagamento ativa a cada 5s
        {lastCheckedAt ? ` · última consulta às ${lastCheckedAt}` : ""}
      </span>
      <button
        type="button"
        onClick={() => void checkStatus(true)}
        disabled={checking}
        className="store-btn store-btn-secondary"
        style={{ padding: "0.45rem 0.9rem", fontSize: "0.8rem" }}
      >
        <IconRefresh size={14} />
        {checking ? "Verificando..." : "Já paguei · Verificar agora"}
      </button>
    </div>
  );
}
