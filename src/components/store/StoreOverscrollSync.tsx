"use client";

import { useEffect } from "react";

const HEADER_SURFACE = "#FFFFFF";
const FOOTER_SURFACE = "#F4EFE2";

/**
 * Sincroniza o fundo raiz do documento (html/body) com a posição da rolagem:
 * - No topo e durante a leitura da página: #FFFFFF (cabeçalho e barra do navegador 100% brancos).
 * - Quando o rodapé entra na metade inferior da tela: #F4EFE2 (overscroll elástico e safe-area
 *   inferiores 100% beges em iOS Safari, Chrome, Samsung Internet e Firefox Mobile).
 * Não toca em <meta name="theme-color"> para manter a barra superior do navegador sempre branca.
 */
export function StoreOverscrollSync() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const root = document.documentElement;
    let rafId = 0;
    let isFooterZone = false;

    const applyZone = (nextFooterZone: boolean) => {
      if (nextFooterZone === isFooterZone) return;
      isFooterZone = nextFooterZone;
      if (nextFooterZone) {
        root.dataset.storeOverscroll = "footer";
      } else {
        delete root.dataset.storeOverscroll;
      }
    };

    const evaluate = () => {
      rafId = 0;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const footer = document.querySelector<HTMLElement>(".store-footer");
      if (!footer) {
        applyZone(false);
        return;
      }
      const vh = window.innerHeight || root.clientHeight || 0;
      const docHeight = Math.max(root.scrollHeight, document.body?.scrollHeight || 0);
      const maxScroll = Math.max(0, docHeight - vh);

      // Se a página tem rolagem e estamos perto do topo (<= 48px), mantém branco puro
      // para o cabeçalho e o bounce elástico superior.
      if (maxScroll > 48 && scrollY <= 48) {
        applyZone(false);
        return;
      }

      const rect = footer.getBoundingClientRect();
      // Ativa o fundo bege raiz assim que o rodapé toca/ultrapassa a base da viewport
      // (inclusive durante o overscroll elástico inferior, quando rect.bottom < vh).
      const atFooterBottom = rect.top < vh && (scrollY >= maxScroll - 120 || rect.bottom <= vh + 24);
      applyZone(atFooterBottom);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(evaluate);
      }
    };

    evaluate();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    window.addEventListener("orientationchange", schedule, { passive: true });

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      if (rafId) window.cancelAnimationFrame(rafId);
      delete root.dataset.storeOverscroll;
      root.style.removeProperty("--store-root-canvas");
    };
  }, []);

  return null;
}

export { HEADER_SURFACE, FOOTER_SURFACE };
