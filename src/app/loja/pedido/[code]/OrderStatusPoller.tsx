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
  const [networkError, setNetworkError] = useState(false);

  const checkStatus = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true);
      try {
        const res = await fetch(`/api/store/orders/${encodeURIComponent(orderCode)}?mode=status`, {
          cache: "no-store",
        });
        if (!res.ok) {
          if (manual) setNetworkError(true);
          return;
        }
        const data = await res.json();
        const newPaymentStatus = data?.order?.payment_status;
        const newStatus = data?.order?.status;
        setNetworkError(false);
        setLastCheckedAt(
          new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        );
        if (
          (newPaymentStatus && newPaymentStatus !== initialPaymentStatus) ||
          newStatus === "paid" ||
          newStatus === "payment_confirmed" ||
          newStatus === "cancelled" ||
          newStatus === "refunded"
        ) {
          router.refresh();
        }
      } catch {
        setNetworkError(true);
      } finally {
        if (manual) setChecking(false);
      }
    },
    [orderCode, initialPaymentStatus, router],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      void checkStatus(false);
    }, 10000);
    return () => clearInterval(timer);
  }, [checkStatus]);

  return (
    <div
      className={`store-poller-bar${networkError ? " is-error" : ""}`}
      role={networkError ? "alert" : "status"}
      aria-live="polite"
    >
      <span>
        {networkError
          ? "Sem conexão ao verificar o pagamento. Tentaremos novamente automaticamente."
          : `Verificação automática de pagamento ativa a cada 10s${lastCheckedAt ? ` · última consulta às ${lastCheckedAt}` : ""}`}
      </span>
      <button
        type="button"
        onClick={() => void checkStatus(true)}
        disabled={checking}
        className="store-btn store-btn-secondary"
        style={{ padding: "0.45rem 0.9rem", fontSize: "0.82rem", minHeight: "40px" }}
      >
        <IconRefresh size={14} />
        {checking ? "Verificando…" : "Já paguei · Verificar agora"}
      </button>
    </div>
  );
}
