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
  decorative?: boolean;
}

type RgbColor = [number, number, number];

// Coordenadas em viewBox 0 0 100 100
// Formato: [M x, y,  C x1, y1, x2, y2, x, y, ...]
const PATHS: Record<"top" | "middle" | "bottom", MorphPathPair> = {
  // Cada linha do hambúrguer converge para um traço real do símbolo oficial SMKON.
  // Coordenadas normalizadas a partir do viewBox 45 35 755 730 do Logo.tsx.
  top: {
    closed: [70,35,60,35,50,35,44,35,39,35,35,35,33,35,32,35,31,35,30,35],
    open: [24.77,4.79,9.40,4.79,9.40,33.56,24.77,33.56,33.77,33.56,40.40,33.56,45.03,33.56,50.86,33.56,54.70,38.49,54.70,49.04],
  },
  middle: {
    closed: [30,50,34,50,38,50,42,50,47,50,52,50,56,50,61,50,66,50,70,50],
    open: [4.64,95.89,4.64,77.40,4.64,58.90,4.64,40.41,13.63,53.20,22.52,65.99,40.40,78.77,58.81,62.43,77.22,46.08,95.63,29.73],
  },
  bottom: {
    closed: [30,65,43.3,65,56.7,65,70,65],
    open: [68.87,70.27,78.00,78.49,87.00,86.71,96.03,94.93],
  },
};

const COLOR_CLOSED: RgbColor = [189, 155, 88]; // #BD9B58 (dourado SMK)
const COLOR_OPEN: RgbColor = [189, 155, 88]; // #BD9B58 (dourado SMK)
const DURATION_MS = 620;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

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
    { isOpen: controlledOpen, onToggle, controlsId, className = "", decorative = false },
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
        const eased = target > startValue ? easeOutCubic(rawT) : easeInOutCubic(rawT);
        const current = startValue + (target - startValue) * eased;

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
        className={`smk-menu-btn ${isOpen ? "is-open" : ""} ${decorative ? "smk-menu-btn--transition-copy" : ""} ${className}`.trim()}
        onClick={decorative ? undefined : handleClick}
        disabled={decorative}
        tabIndex={decorative ? -1 : undefined}
        aria-hidden={decorative ? true : undefined}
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
          <path
            className="smk-menu-symbol-cap"
            d="M 24.0 1.37 L 81.1 1.37 L 73.9 8.22 L 24.0 8.22 Z"
            fill={strokeColor}
            opacity={Math.max(0, Math.min(1, (progress - 0.58) / 0.3))}
          />
        </svg>
      </button>
    );
  },
);
