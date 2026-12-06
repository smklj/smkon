/**
 * Réguas do workspace (M2): escolha do passo e marcas, em unidades do documento (px).
 * Passos "redondos" 1-2-5 × 10ⁿ, como Photoshop e Figma; a marca principal fica a pelo
 * menos `minMajorPx` px CSS da vizinha em qualquer zoom.
 */

const NICE = [1, 2, 5] as const;

export type RulerStep = { major: number; minor: number };

export function rulerStep(zoom: number, minMajorPx = 64, minMinorPx = 6): RulerStep {
  let major = 1;
  outer: for (let exp = 0; exp <= 6; exp++) {
    for (const m of NICE) {
      const step = m * 10 ** exp;
      if (step * zoom >= minMajorPx) {
        major = step;
        break outer;
      }
      major = step;
    }
  }
  const mantissa = major / 10 ** Math.floor(Math.log10(major) + 1e-9);
  const candidates = Math.round(mantissa) === 2 ? [4, 2] : Math.round(mantissa) === 5 ? [5] : [10, 5, 2];
  let minor = major;
  for (const divisions of candidates) {
    const step = major / divisions;
    if (Number.isInteger(step) && step * zoom >= minMinorPx) {
      minor = step;
      break;
    }
  }
  return { major, minor };
}

export type RulerTick = { value: number; major: boolean };

/** Marcas no intervalo [from, to] do documento (de qualquer sinal: a régua passa da borda). */
export function rulerTicks(from: number, to: number, step: RulerStep, maxTicks = 2000): RulerTick[] {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const first = Math.ceil(lo / step.minor);
  const last = Math.floor(hi / step.minor);
  if (last - first > maxTicks) return [];
  const ticks: RulerTick[] = [];
  for (let n = first; n <= last; n++) {
    const value = n * step.minor;
    ticks.push({ value, major: Math.abs(value / step.major - Math.round(value / step.major)) < 1e-9 });
  }
  return ticks;
}

/** Guia do workspace: vertical (eixo x) ou horizontal (eixo y), em unidades do documento. */
export type Guide = { id: string; axis: "x" | "y"; position: number };

export const MAX_GUIDES = 200;

export function sanitizeGuides(value: unknown): Guide[] {
  if (!Array.isArray(value)) return [];
  const out: Guide[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { id, axis, position } = item as Record<string, unknown>;
    if (typeof id !== "string" || id.length > 40) continue;
    if (axis !== "x" && axis !== "y") continue;
    if (typeof position !== "number" || !Number.isFinite(position) || Math.abs(position) > 100_000) continue;
    out.push({ id, axis, position: Math.round(position * 100) / 100 });
    if (out.length >= MAX_GUIDES) break;
  }
  return out;
}
