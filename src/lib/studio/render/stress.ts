/**
 * Cena de carga do motor (M1): documento v2 VÁLIDO com N camadas, usado para medir o
 * compositor (meta do plano: 60 fps arrastando com 50 camadas). Determinística: a mesma
 * contagem gera sempre o mesmo documento, para comparar medições entre máquinas.
 *
 * Mistura o que pesa de verdade: fundo de marca em tela cheia, formas com borda, textos,
 * halos, os 16 modos de mesclagem, opacidades parciais e grupos isolados.
 */
import { SCENE_LIMITS } from "../../scene/schema.ts";
import { parseStudioDocument } from "../document/schema.ts";
import { BLEND_MODES, type StudioDocument, type StudioNode } from "../document/types.ts";

export const STRESS_MIN_LAYERS = 10;
/** Teto do documento: 120 camadas por página (SCENE_LIMITS.maxLayersPerPage). */
export const STRESS_MAX_LAYERS = SCENE_LIMITS.maxLayersPerPage;

const PALETTE = ["#2563FF", "#00F0FF", "#FF4FD8", "#FFB547", "#3DDC97", "#FF6B6B", "#FFFFFF", "#8F8F8F"];
const WORDS = ["OFERTA", "FONE", "PREÇO", "ACHADO", "TOP 5", "FRETE", "NOVO", "SMKON"];

/** Gerador pseudoaleatório pequeno e estável (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildStressDocument(layerCount: number, size: { width: number; height: number } = { width: 1080, height: 1350 }): StudioDocument {
  const count = Math.round(Math.min(STRESS_MAX_LAYERS, Math.max(STRESS_MIN_LAYERS, layerCount)));
  const random = rng(count * 7919);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const { width, height } = size;

  const nodes: StudioNode[] = [{ id: "fundo", type: "brand", element: "smk-backdrop", x: 0, y: 0, props: { variant: "post" }, name: "Fundo" }];
  let group: { id: string; children: StudioNode[] } | null = null;
  let groups = 0;

  for (let i = 1; i < count; i++) {
    const kind = i % 4;
    const blendMode = BLEND_MODES[i % BLEND_MODES.length];
    const opacity = Number((0.55 + random() * 0.45).toFixed(2));
    const x = Math.round(random() * (width - 260));
    const y = Math.round(random() * (height - 260));
    let node: StudioNode;
    if (kind === 0) {
      node = { id: `texto-${i}`, type: "text", text: pick(WORDS), font: i % 8 === 0 ? "badge" : "display", size: 40 + Math.round(random() * 60), color: pick(PALETTE), x, y: y + 100, blendMode, opacity };
    } else if (kind === 1) {
      node = { id: `halo-${i}`, type: "brand", element: "smk-halo", x: x + 120, y: y + 120, props: { r: 60 + Math.round(random() * 120), accent: pick(PALETTE), secondary: pick(PALETTE), inner: 0.6, mid: 0.25 }, blendMode, opacity };
    } else {
      node = {
        id: `forma-${i}`,
        type: "rect",
        x,
        y,
        width: 80 + Math.round(random() * 200),
        height: 60 + Math.round(random() * 200),
        radius: Math.round(random() * 40),
        fill: pick(PALETTE),
        ...(kind === 3 ? { stroke: pick(PALETTE), strokeWidth: 4 } : {}),
        rotation: Math.round(random() * 90) - 45,
        blendMode,
        opacity,
      };
    }
    // A cada 12 camadas, um grupo isolado (Tela, 90%) com as próximas 5.
    if (i % 12 === 0 && groups < 9) {
      group = { id: `grupo-${++groups}`, children: [] };
      nodes.push({ type: "group", id: group.id, name: `Grupo ${groups}`, opacity: 0.9, blendMode: "screen", children: group.children });
    }
    if (group && group.children.length < 5) group.children.push(node);
    else {
      group = null;
      nodes.push(node);
    }
  }

  return parseStudioDocument({ schema: 2, kind: "image", width, height, pages: [{ id: "carga", nodes }] });
}
