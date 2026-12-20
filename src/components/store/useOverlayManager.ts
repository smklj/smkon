"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Gerenciador único de Scroll Lock e pilha de overlays (Drawer, Carrinho,
 * Favoritos, Filtros, Chat mobile e Modais). Evita mecanismos globais
 * concorrentes e restaura a posição exata de rolagem ao fechar o último overlay.
 */
const overlayStack: string[] = [];
let savedScrollY = 0;
let prevBodyOverflow = "";
let prevBodyPaddingRight = "";

function acquireScrollLock(id: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (overlayStack.length === 0) {
    savedScrollY = window.scrollY;
    prevBodyOverflow = document.body.style.overflow;
    prevBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.documentElement.dataset.overlayOpen = "true";
  }
  overlayStack.push(id);
}

function releaseScrollLock(id: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const idx = overlayStack.lastIndexOf(id);
  if (idx !== -1) overlayStack.splice(idx, 1);
  if (overlayStack.length === 0) {
    document.body.style.overflow = prevBodyOverflow;
    document.body.style.paddingRight = prevBodyPaddingRight;
    delete document.documentElement.dataset.overlayOpen;
    if (window.scrollY !== savedScrollY) {
      window.scrollTo(0, savedScrollY);
    }
  }
}

function forceReleaseAllScrollLocks() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (overlayStack.length > 0) {
    overlayStack.length = 0;
    document.body.style.overflow = prevBodyOverflow;
    document.body.style.paddingRight = prevBodyPaddingRight;
  }
  delete document.documentElement.dataset.overlayOpen;
}

function isTopOverlay(id: string): boolean {
  return overlayStack.length > 0 && overlayStack[overlayStack.length - 1] === id;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

export function useOverlayDialog({
  id,
  open,
  panelRef,
  onClose,
  lockScroll = true,
  returnFocusRef,
}: {
  id: string;
  open: boolean;
  panelRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  lockScroll?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const onCloseRef = useRef(onClose);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const returnTarget = returnFocusRef?.current ?? null;
    lastFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (lockScroll) acquireScrollLock(id);

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const auto = panel.querySelector<HTMLElement>("[data-autofocus]");
      if (auto) {
        auto.focus();
      } else {
        const first = panel.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (first) first.focus();
        else panel.focus();
      }
    }, 0);

    const handleHistoryNavigation = () => onCloseRef.current();
    const handlePageShow = () => {
      forceReleaseAllScrollLocks();
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (lockScroll && !isTopOverlay(id)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("popstate", handleHistoryNavigation);
    window.addEventListener("hashchange", handleHistoryNavigation);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("popstate", handleHistoryNavigation);
      window.removeEventListener("hashchange", handleHistoryNavigation);
      window.removeEventListener("pageshow", handlePageShow);
      if (lockScroll) releaseScrollLock(id);
      const target = returnTarget ?? lastFocusedRef.current;
      if (target && document.contains(target)) {
        target.focus();
      }
    };
  }, [id, open, panelRef, lockScroll, returnFocusRef]);
}

/**
 * Adapta overlays mobile (ex.: Chat de Suporte) ao teclado virtual via visualViewport.
 * Atualiza CSS variables direto no ref com requestAnimationFrame (zero useState por frame).
 */
export function useVisualViewportOffset(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const vv = window.visualViewport;
    const el = targetRef.current;
    if (!vv || !el) return;

    let rafId = 0;
    const update = () => {
      rafId = 0;
      const node = targetRef.current;
      if (!node) return;
      const keyboardOffset = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      node.style.setProperty("--vv-height", `${Math.round(vv.height)}px`);
      node.style.setProperty("--vv-offset-bottom", `${Math.round(keyboardOffset)}px`);
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    update();
    vv.addEventListener("resize", schedule);
    vv.addEventListener("scroll", schedule);

    return () => {
      vv.removeEventListener("resize", schedule);
      vv.removeEventListener("scroll", schedule);
      if (rafId) window.cancelAnimationFrame(rafId);
      el.style.removeProperty("--vv-height");
      el.style.removeProperty("--vv-offset-bottom");
    };
  }, [targetRef, enabled]);
}

/**
 * Arraste controlado por ref (zero useState por frame) para fechar Bottom Sheets
 * ou Drawer lateral sem interceptar a rolagem interna dos itens.
 */
export function useSheetDrag({
  sheetRef,
  enabled,
  direction = "down",
  thresholdPx = 90,
  onClose,
}: {
  sheetRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  direction?: "down" | "left";
  thresholdPx?: number;
  onClose: () => void;
}) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!enabled) return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let active = false;
    let lastDelta = 0;
    let pointerId: number | null = null;

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Permite arrastar a partir da alça ou cabeçalho; evita interceptar inputs/botões
      if (target.closest("input, textarea, select, a, button")) return;
      const fromHandle = Boolean(target.closest("[data-sheet-drag-handle]"));
      if (direction === "down" && !fromHandle) return;

      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      lastDelta = 0;
      active = true;
      pointerId = e.pointerId;
      sheet.style.transition = "none";
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        // Alguns navegadores ignoram captura em elementos sintéticos
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!active || (pointerId !== null && e.pointerId !== pointerId)) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (direction === "down") {
        // Ignora gestos predominantemente horizontais
        if (Math.abs(dx) > Math.abs(dy) && lastDelta === 0) return;
        const clamped = Math.max(0, dy);
        lastDelta = clamped;
        sheet.style.transform = `translate3d(0, ${clamped}px, 0)`;
      } else {
        // Gaveta lateral esquerda: fecha arrastando para a esquerda
        if (Math.abs(dy) > Math.abs(dx) && lastDelta === 0) return;
        const clamped = Math.min(0, dx);
        lastDelta = Math.abs(clamped);
        sheet.style.transform = `translate3d(${clamped}px, 0, 0)`;
      }
    };

    const finishDrag = () => {
      if (!active) return;
      active = false;
      pointerId = null;
      const elapsed = Math.max(1, performance.now() - startTime);
      const velocity = lastDelta / elapsed;
      const shouldClose = lastDelta >= thresholdPx || (lastDelta > 40 && velocity > 0.45);

      sheet.style.transition = "transform 220ms cubic-bezier(0.32, 0.72, 0, 1)";
      if (shouldClose) {
        sheet.style.transform =
          direction === "down" ? "translate3d(0, 100%, 0)" : "translate3d(-100%, 0, 0)";
        window.setTimeout(() => {
          onCloseRef.current();
        }, 180);
      } else {
        sheet.style.transform = "translate3d(0, 0, 0)";
      }
    };

    sheet.addEventListener("pointerdown", handlePointerDown);
    sheet.addEventListener("pointermove", handlePointerMove);
    sheet.addEventListener("pointerup", finishDrag);
    sheet.addEventListener("pointercancel", finishDrag);

    return () => {
      sheet.removeEventListener("pointerdown", handlePointerDown);
      sheet.removeEventListener("pointermove", handlePointerMove);
      sheet.removeEventListener("pointerup", finishDrag);
      sheet.removeEventListener("pointercancel", finishDrag);
      sheet.style.transform = "";
      sheet.style.transition = "";
    };
  }, [sheetRef, enabled, direction, thresholdPx]);
}

/**
 * Progressive enhancement com View Transitions API sem bloquear navegação,
 * histórico, SEO ou scroll restoration em navegadores sem suporte.
 */
export function runViewTransition(update: () => void) {
  if (typeof document === "undefined" || typeof window === "undefined") {
    update();
    return;
  }
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (!prefersReduced && typeof doc.startViewTransition === "function") {
    doc.startViewTransition(update);
  } else {
    update();
  }
}
