"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { CONSENT_CHANGE_EVENT, captureAttribution, trackFunnelEvent } from "@/lib/analytics/browser";

/**
 * Captura as UTMs/origem a cada página da loja (L5). Fica no layout; não desenha nada.
 * Sem medição permitida, `captureAttribution` não faz nada.
 */
export function AttributionCapture() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();

  useEffect(() => {
    captureAttribution();
  }, [pathname, query]);

  // Quem aceita a medição depois de chegar ainda tem a origem da página atual registrada.
  useEffect(() => {
    const onChange = () => captureAttribution();
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
  }, []);

  return null;
}

/** `view_item` uma vez por produto exibido (produto próprio ou de afiliado). */
export function TrackViewItem({ productId, enabled = true }: { productId: string; enabled?: boolean }) {
  useEffect(() => {
    if (!enabled) return;
    // Depois do primeiro desenho: não disputa com a imagem principal (LCP).
    const timer = window.setTimeout(() => {
      trackFunnelEvent("view_item", [{ product_id: productId, variant_id: null, quantity: 1 }]);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [productId, enabled]);
  return null;
}
