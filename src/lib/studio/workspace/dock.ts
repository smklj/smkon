/**
 * Painéis encaixáveis do workspace (M2): cada painel fica em uma das duas docas (esquerda
 * ou direita), numa ordem, aberto ou recolhido. Modelo puro e serializável (localStorage);
 * a tela só desenha o que este modelo diz.
 */

export const PANEL_IDS = ["camadas", "historico", "propriedades", "versoes"] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type DockSide = "left" | "right";

export const PANEL_TITLE: Record<PanelId, string> = {
  camadas: "Camadas",
  historico: "Histórico",
  propriedades: "Propriedades",
  versoes: "Versões",
};

export type DockLayout = { left: PanelId[]; right: PanelId[]; collapsed: PanelId[] };

export const DEFAULT_DOCK: DockLayout = { left: ["camadas", "historico"], right: ["propriedades", "versoes"], collapsed: [] };

export function sidePanels(layout: DockLayout, side: DockSide): PanelId[] {
  return side === "left" ? layout.left : layout.right;
}

export function panelSide(layout: DockLayout, id: PanelId): DockSide {
  return layout.left.includes(id) ? "left" : "right";
}

/** Move o painel para `side` na posição `index` (no fim, se omitida). */
export function movePanel(layout: DockLayout, id: PanelId, side: DockSide, index?: number): DockLayout {
  const left = layout.left.filter((panel) => panel !== id);
  const right = layout.right.filter((panel) => panel !== id);
  const target = side === "left" ? left : right;
  const at = index === undefined ? target.length : Math.max(0, Math.min(target.length, index));
  target.splice(at, 0, id);
  return { ...layout, left, right };
}

export function toggleCollapsed(layout: DockLayout, id: PanelId): DockLayout {
  const collapsed = layout.collapsed.includes(id) ? layout.collapsed.filter((panel) => panel !== id) : [...layout.collapsed, id];
  return { ...layout, collapsed };
}

/** Aceita só ids conhecidos, cada um uma vez; o que faltar volta para a doca padrão. */
export function sanitizeDock(value: unknown): DockLayout {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const seen = new Set<PanelId>();
  const pick = (list: unknown): PanelId[] =>
    (Array.isArray(list) ? list : []).filter((id): id is PanelId => {
      if (!(PANEL_IDS as readonly string[]).includes(id as string) || seen.has(id as PanelId)) return false;
      seen.add(id as PanelId);
      return true;
    });
  const left = pick(raw.left);
  const right = pick(raw.right);
  for (const id of PANEL_IDS) {
    if (seen.has(id)) continue;
    (DEFAULT_DOCK.left.includes(id) ? left : right).push(id);
  }
  const collapsed = Array.isArray(raw.collapsed) ? raw.collapsed.filter((id): id is PanelId => (PANEL_IDS as readonly string[]).includes(id as string)) : [];
  return { left, right, collapsed: [...new Set(collapsed)] };
}
