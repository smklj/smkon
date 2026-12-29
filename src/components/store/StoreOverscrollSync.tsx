"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const HEADER_SURFACE = "#FFFFFF";
const FOOTER_SURFACE = "#F4EFE2";

/**
 * Garante simultaneamente em iOS Safari, Chrome, Samsung Internet e Firefox Mobile:
 * 1) Cabeçalho e barra superior do navegador SEMPRE brancos (#FFFFFF) em qualquer página
 *    ou navegação interna (reseta imediatamente a cada troca de rota do App Router).
 * 2) Rodapé e overscroll inferior SEMPRE beges (#F4EFE2) sem faixa branca ao puxar além
 *    do final da página, aplicando a cor inline em html/body (para o Safari iOS atualizar
 *    instantaneamente o rubber-band canvas) apenas quando o usuário realmente rolou até o
 *    final da página (scrollY > 180px e rodapé encostado na base da tela).
 */
export function StoreOverscrollSync() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const root = document.documentElement;
    const body = document.body;
    let rafId = 0;
    let currentZone: "header" | "footer" | null = null;

    const applyZone = (nextZone: "header" | "footer") => {
      if (nextZone === currentZone) return;
      currentZone = nextZone;
      if (nextZone === "footer") {
        root.dataset.storeOverscroll = "footer";
        root.style.backgroundColor = FOOTER_SURFACE;
        if (body) body.style.backgroundColor = FOOTER_SURFACE;
      } else {
        delete root.dataset.storeOverscroll;
        root.style.backgroundColor = HEADER_SURFACE;
        if (body) body.style.backgroundColor = HEADER_SURFACE;
      }
    };

    const evaluate = () => {
      rafId = 0;
      const scrollY = window.scrollY || window.pageYOffset || 0;

      // Em páginas curtas ou em qualquer posição próxima ao topo (<= 180px), mantém html/body
      // estritamente brancos (#FFFFFF) para que o Safari iOS nunca pinte a barra superior de bege.
      if (scrollY <= 180) {
        applyZone("header");
        return;
      }

      const footer = document.querySelector<HTMLElement>(".store-footer");
      if (!footer) {
        applyZone("header");
        return;
      }

      const vh = window.innerHeight || root.clientHeight || 0;
      const rect = footer.getBoundingClientRect();

      // Só alterna o canvas raiz para bege quando o rodapé já alcançou a base da viewport
      // (ou durante o overscroll elástico inferior, quando rect.bottom sobe acima de vh).
      const footerReachesBottom = rect.top < vh && rect.bottom <= vh + 40;
      applyZone(footerReachesBottom ? "footer" : "header");
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(evaluate);
      }
    };

    // Ao trocar de rota na loja, reseta imediatamente para branco antes da medição.
    applyZone("header");
    schedule();

    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("touchmove", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("orientationchange", schedule, { passive: true });
    window.addEventListener("pageshow", schedule, { passive: true });

    const vv = window.visualViewport;
    vv?.addEventListener("resize", schedule, { passive: true });
    vv?.addEventListener("scroll", schedule, { passive: true });

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("touchmove", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.removeEventListener("pageshow", schedule);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      if (rafId) window.cancelAnimationFrame(rafId);
      delete root.dataset.storeOverscroll;
      root.style.removeProperty("background-color");
      body?.style.removeProperty("background-color");
    };
  }, [pathname]);

  return null;
}

export { HEADER_SURFACE, FOOTER_SURFACE };
