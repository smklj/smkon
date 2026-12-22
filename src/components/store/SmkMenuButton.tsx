"use client";

import { forwardRef, useEffect, useRef, useState } from "react";

export interface SmkMenuButtonProps {
  isOpen?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  controlsId?: string;
  className?: string;
}

const MATTE_GOLD = "#B8964A";
const DURATION_MS = 420;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function interpolateBezier(from: number[], to: number[], t: number): string {
  const mix = (a: number, b: number) => (a + (b - a) * t).toFixed(2);
  let d = `M ${mix(from[0], to[0])} ${mix(from[1], to[1])}`;
  for (let i = 2; i < from.length; i += 6) {
    d +=
      ` C ${mix(from[i], to[i])} ${mix(from[i + 1], to[i + 1])}` +
      ` ${mix(from[i + 2], to[i + 2])} ${mix(from[i + 3], to[i + 3])}` +
      ` ${mix(from[i + 4], to[i + 4])} ${mix(from[i + 5], to[i + 5])}`;
  }
  return d;
}

/**
 * Caminhos Bézier no espaço de coordenadas oficial do símbolo SMKON (0..800 x 0..760),
 * permitindo transformar as 3 linhas do hambúrguer exatamente na geometria original do símbolo
 * sem distorção nem redesenho da marca.
 */
const SYMBOL_MORPH = {
  top: {
    closed: [
      680, 175,
      540, 175, 400, 175, 320, 175,
      240, 175, 180, 175, 145, 175,
      125, 175, 112, 175, 100, 175,
    ],
    open: [
      640, 70,
      504, 70, 368, 70, 232, 70,
      92, 70, 92, 280, 232, 280,
      345, 280, 425, 295, 458, 393,
    ],
  },
  middle: {
    closed: [
      100, 390,
      160, 390, 220, 390, 280, 390,
      350, 390, 420, 390, 490, 390,
      555, 390, 620, 390, 680, 390,
    ],
    open: [
      80, 735,
      80, 600, 80, 465, 80, 330,
      170, 423, 260, 517, 350, 610,
      487, 491, 625, 371, 762, 252,
    ],
  },
  bottom: {
    closed: [100, 605, 293, 605, 487, 605, 680, 605],
    open: [560, 548, 630, 608, 700, 668, 770, 728],
  },
};

/** Mesmas letras vetoriais oficiais de `src/components/brand/Logo.tsx` (inalteradas). */
const OFFICIAL_WORDMARK = [
  { x: 0, d: "M72 18 C62 4 22 0 12 22 C2 46 34 49 46 51 C64 54 84 62 76 82 C66 104 22 100 6 80" },
  { x: 124, d: "M4 100 L4 4 L48 72 L92 4 L92 100" },
  { x: 266, d: "M4 0 L4 100 M76 0 L4 60 M28 40 L78 100" },
  { x: 392, d: "M52 4 A48 48 0 1 1 51.9 4 Z" },
  { x: 542, d: "M4 100 L4 4 L80 96 L80 0" },
];

function useMorphProgress(isOpen: boolean): number {
  const [progress, setProgress] = useState<number>(isOpen ? 1 : 0);
  const progressRef = useRef<number>(isOpen ? 1 : 0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const target = isOpen ? 1 : 0;
    const startValue = progressRef.current;
    const distance = Math.abs(target - startValue);
    if (distance === 0) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      const timer = window.setTimeout(() => {
        progressRef.current = target;
        setProgress(target);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const duration = DURATION_MS * distance;
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const rawT = Math.min(elapsed / duration, 1);
      const current = startValue + (target - startValue) * easeInOutCubic(rawT);

      progressRef.current = current;
      setProgress(current);

      if (rawT < 1) {
        frameRef.current = requestAnimationFrame(animate);
      } else {
        frameRef.current = null;
      }
    };

    frameRef.current = requestAnimationFrame(animate);
    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
      }
    };
  }, [isOpen]);

  return progress;
}

/**
 * Botão Hambúrguer minimalista do cabeçalho mobile:
 * - Sem bordas, sem contornos, sem fundo, sem sombras.
 * - Preserva apenas o ícone dourado SMKON (#B8964A) com área de toque >= 44x44px.
 */
export const SmkMenuButton = forwardRef<HTMLButtonElement, SmkMenuButtonProps>(
  function SmkMenuButton(
    { isOpen = false, onToggle, controlsId, className = "" },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type="button"
        className={`smk-menu-btn ${isOpen ? "is-open" : ""} ${className}`.trim()}
        onClick={() => onToggle?.(!isOpen)}
        aria-expanded={isOpen}
        aria-controls={controlsId}
        aria-label={isOpen ? "Fechar menu de navegação" : "Abrir menu de navegação"}
      >
        <svg
          className="smk-menu-icon"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <line x1="3" y1="6.5" x2="21" y2="6.5" stroke={MATTE_GOLD} strokeWidth="2" strokeLinecap="round" />
          <line x1="3" y1="12" x2="21" y2="12" stroke={MATTE_GOLD} strokeWidth="2" strokeLinecap="round" />
          <line x1="3" y1="17.5" x2="21" y2="17.5" stroke={MATTE_GOLD} strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    );
  },
);

/**
 * Composição única da marca na transição do menu mobile:
 * Transforma as 3 linhas do hambúrguer diretamente em SÍMBOLO SMKON + TIPOGRAFIA SMKON
 * usando o viewBox e proporções oficiais (`10 18 1075 244`) de `Logo.tsx`, sem duplicidade.
 */
export function SmkDrawerBrand({
  isOpen,
  className = "",
}: {
  isOpen: boolean;
  className?: string;
}) {
  const progress = useMorphProgress(isOpen);

  // Fase final assenta com precisão no símbolo vetorial oficial (incluindo o corte chanfrado superior)
  const officialSymbolOpacity = Math.max(0, Math.min(1, (progress - 0.72) / 0.28));
  const morphLinesOpacity = 1 - officialSymbolOpacity;

  // Tipografia SMKON desliza suavemente integrando-se ao símbolo
  const wordmarkProgress = Math.max(0, Math.min(1, (progress - 0.2) / 0.8));
  const wordmarkOffsetX = (1 - wordmarkProgress) * -18;
  const lineCap: "butt" | "round" = progress > 0.55 ? "butt" : "round";

  return (
    <svg
      className={className}
      viewBox="10 18 1075 244"
      role="img"
      aria-label="SMKON"
    >
      <title>SMKON</title>

      {/* Símbolo: transição contínua hambúrguer -> monograma oficial SMKON */}
      <g transform="translate(0 12) scale(0.32)">
        {morphLinesOpacity > 0.001 && (
          <g opacity={morphLinesOpacity}>
            <path
              d={interpolateBezier(SYMBOL_MORPH.top.closed, SYMBOL_MORPH.top.open, progress)}
              fill="none"
              stroke={MATTE_GOLD}
              strokeWidth="50"
              strokeLinecap={lineCap}
              strokeLinejoin="miter"
              strokeMiterlimit="10"
            />
            <path
              d={interpolateBezier(SYMBOL_MORPH.middle.closed, SYMBOL_MORPH.middle.open, progress)}
              fill="none"
              stroke={MATTE_GOLD}
              strokeWidth="50"
              strokeLinecap={lineCap}
              strokeLinejoin="miter"
              strokeMiterlimit="10"
            />
            <path
              d={interpolateBezier(SYMBOL_MORPH.bottom.closed, SYMBOL_MORPH.bottom.open, progress)}
              fill="none"
              stroke={MATTE_GOLD}
              strokeWidth="50"
              strokeLinecap={lineCap}
            />
          </g>
        )}

        {officialSymbolOpacity > 0.001 && (
          <g fill={MATTE_GOLD} stroke={MATTE_GOLD} strokeLinecap="butt" opacity={officialSymbolOpacity}>
            <polygon points="226,45 662,45 606,95 226,95" stroke="none" />
            <path d="M232 70 A105 105 0 0 0 232 280 L385 280 A80 80 0 0 1 458 393" fill="none" strokeWidth="50" />
            <path d="M80 735 L80 330 L350 610 L762 252" fill="none" strokeWidth="50" strokeLinejoin="miter" strokeMiterlimit="10" />
            <path d="M560 548 L770 728" fill="none" strokeWidth="50" />
          </g>
        )}
      </g>

      {/* Tipografia oficial SMKON integrada horizontalmente */}
      <g
        transform={`translate(${(315 + wordmarkOffsetX).toFixed(2)} 76) scale(1.22)`}
        fill="none"
        stroke={MATTE_GOLD}
        strokeWidth="10.5"
        strokeLinejoin="miter"
        strokeMiterlimit="10"
        opacity={wordmarkProgress}
      >
        {OFFICIAL_WORDMARK.map((letter) => (
          <path key={letter.x} transform={`translate(${letter.x} 0)`} d={letter.d} />
        ))}
      </g>
    </svg>
  );
}
