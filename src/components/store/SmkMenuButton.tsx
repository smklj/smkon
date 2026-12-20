"use client";

import { forwardRef, useEffect, useRef, useState } from "react";

interface MorphPathPair {
  closed: number[];
  open: number[];
}

export interface SmkMenuButtonProps {
  isOpen?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  controlsId?: string;
  className?: string;
}

type RgbColor = [number, number, number];

// Coordenadas em viewBox 0 0 100 100
// Formato: [M x, y,  C x1, y1, x2, y2, x, y, ...]
const PATHS: Record<"top" | "middle" | "bottom", MorphPathPair> = {
  // Linha superior -> "S"
  top: {
    closed: [
      70, 35,
      60, 35, 50, 35, 44, 35,
      39, 35, 35, 35, 33, 35,
      32, 35, 31, 35, 30, 35,
    ],
    open: [
      67, 22,
      57, 22, 47, 22, 38, 22,
      25, 22, 25, 40, 38, 40,
      46, 40, 50, 42, 53, 49,
    ],
  },
  // Linha do meio -> "M" + diagonal superior do "K"
  middle: {
    closed: [
      30, 50,
      34, 50, 38, 50, 42, 50,
      47, 50, 52, 50, 56, 50,
      61, 50, 66, 50, 70, 50,
    ],
    open: [
      25, 78,
      25, 68, 25, 58, 25, 48,
      31.7, 54.7, 38.3, 61.3, 45, 68,
      54.3, 58.7, 63.7, 49.3, 73, 40,
    ],
  },
  // Linha inferior -> perna inferior do "K"
  bottom: {
    closed: [30, 65, 43.3, 65, 56.7, 65, 70, 65],
    open: [60, 65, 64.33, 69.33, 68.67, 73.67, 73, 78],
  },
};

const COLOR_CLOSED: RgbColor = [189, 155, 88]; // #BD9B58 (dourado SMK)
const COLOR_OPEN: RgbColor = [189, 155, 88]; // #BD9B58 (dourado SMK)
const DURATION_MS = 520;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function interpolatePath(from: number[], to: number[], t: number): string {
  const lerp = (a: number, b: number) => (a + (b - a) * t).toFixed(2);
  let d = `M ${lerp(from[0], to[0])} ${lerp(from[1], to[1])}`;
  for (let i = 2; i < from.length; i += 6) {
    d +=
      ` C ${lerp(from[i], to[i])} ${lerp(from[i + 1], to[i + 1])}` +
      ` ${lerp(from[i + 2], to[i + 2])} ${lerp(from[i + 3], to[i + 3])}` +
      ` ${lerp(from[i + 4], to[i + 4])} ${lerp(from[i + 5], to[i + 5])}`;
  }
  return d;
}

function interpolateColor(c1: RgbColor, c2: RgbColor, t: number): string {
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * t);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * t);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

export const SmkMenuButton = forwardRef<HTMLButtonElement, SmkMenuButtonProps>(
  function SmkMenuButton(
    { isOpen: controlledOpen, onToggle, controlsId, className = "" },
    ref,
  ) {
    const [internalOpen, setInternalOpen] = useState(false);
    const isControlled = controlledOpen !== undefined;
    const isOpen = isControlled ? controlledOpen : internalOpen;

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
        const t = window.setTimeout(() => {
          progressRef.current = target;
          setProgress(target);
        }, 0);
        return () => window.clearTimeout(t);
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

    const handleClick = () => {
      const nextState = !isOpen;
      if (!isControlled) setInternalOpen(nextState);
      onToggle?.(nextState);
    };

    const strokeColor = interpolateColor(COLOR_CLOSED, COLOR_OPEN, progress);
    const lineCap: "butt" | "round" = progress > 0.5 ? "butt" : "round";

    return (
      <button
        ref={ref}
        type="button"
        className={`smk-menu-btn ${isOpen ? "is-open" : ""} ${className}`.trim()}
        onClick={handleClick}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-controls={controlsId}
        aria-label={isOpen ? "Fechar menu de navegação" : "Abrir menu de navegação"}
      >
        <svg
          className="smk-menu-icon"
          viewBox="0 0 100 100"
          fill="none"
          aria-hidden="true"
        >
          <path
            d={interpolatePath(PATHS.top.closed, PATHS.top.open, progress)}
            stroke={strokeColor}
            strokeWidth="5.4"
            strokeLinecap={lineCap}
            strokeLinejoin="miter"
            strokeMiterlimit="6"
          />
          <path
            d={interpolatePath(PATHS.middle.closed, PATHS.middle.open, progress)}
            stroke={strokeColor}
            strokeWidth="5.4"
            strokeLinecap={lineCap}
            strokeLinejoin="miter"
            strokeMiterlimit="6"
          />
          <path
            d={interpolatePath(PATHS.bottom.closed, PATHS.bottom.open, progress)}
            stroke={strokeColor}
            strokeWidth="5.4"
            strokeLinecap={lineCap}
            strokeLinejoin="miter"
            strokeMiterlimit="6"
          />
        </svg>
      </button>
    );
  },
);
