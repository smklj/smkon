/**
 * Atalhos do workspace (M2): registro de ações, combinações padrão (as de Photoshop/Figma
 * para o que já existe) e personalização com detecção de conflito. "Mod" = Ctrl no
 * Windows/Linux e ⌘ no macOS. Puro: o componente traduz o KeyboardEvent com eventCombo().
 *
 * Teclas de ferramentas que ainda não existem (B pincel, E borracha, C recorte, M letreiro,
 * L laço, W varinha, I conta-gotas, [ ] tamanho do pincel, S carimbo) ficam RESERVADAS: não
 * são exibidas nem fazem nada até o marco que entrega a ferramenta (M4/M5/M6).
 */

export type ActionId =
  | "tool.move"
  | "tool.hand"
  | "tool.zoom"
  | "tool.text"
  | "tool.rect"
  | "edit.undo"
  | "edit.redo"
  | "edit.delete"
  | "edit.duplicate"
  | "edit.deselect"
  | "layer.forward"
  | "layer.backward"
  | "layer.front"
  | "layer.back"
  | "layer.toggleVisible"
  | "view.zoomIn"
  | "view.zoomOut"
  | "view.fit"
  | "view.actual"
  | "view.rulers"
  | "view.guides"
  | "view.snap"
  | "view.clearGuides"
  | "app.palette"
  | "app.shortcuts"
  | "file.saveVersion"
  | "file.exportPng"
  | "file.placeImage";

export type ActionGroup = "Ferramentas" | "Editar" | "Camada" | "Exibir" | "Arquivo" | "Aplicativo";

export type ActionInfo = { id: ActionId; label: string; group: ActionGroup; defaults: string[] };

export const ACTIONS: readonly ActionInfo[] = [
  { id: "tool.move", label: "Ferramenta Mover", group: "Ferramentas", defaults: ["V"] },
  { id: "tool.hand", label: "Ferramenta Mão (pan)", group: "Ferramentas", defaults: ["H"] },
  { id: "tool.zoom", label: "Ferramenta Zoom", group: "Ferramentas", defaults: ["Z"] },
  { id: "tool.text", label: "Ferramenta Texto", group: "Ferramentas", defaults: ["T"] },
  { id: "tool.rect", label: "Ferramenta Retângulo", group: "Ferramentas", defaults: ["R"] },
  { id: "edit.undo", label: "Desfazer", group: "Editar", defaults: ["Mod+Z"] },
  { id: "edit.redo", label: "Refazer", group: "Editar", defaults: ["Mod+Shift+Z", "Mod+Y"] },
  { id: "edit.delete", label: "Excluir camada", group: "Editar", defaults: ["Delete", "Backspace"] },
  { id: "edit.duplicate", label: "Duplicar camada", group: "Editar", defaults: ["Mod+J", "Mod+D"] },
  { id: "edit.deselect", label: "Desmarcar", group: "Editar", defaults: ["Escape"] },
  { id: "layer.forward", label: "Trazer para frente", group: "Camada", defaults: ["Mod+]"] },
  { id: "layer.backward", label: "Enviar para trás", group: "Camada", defaults: ["Mod+["] },
  { id: "layer.front", label: "Trazer para o topo", group: "Camada", defaults: ["Mod+Shift+]"] },
  { id: "layer.back", label: "Enviar para o fundo", group: "Camada", defaults: ["Mod+Shift+["] },
  { id: "layer.toggleVisible", label: "Mostrar/ocultar camada", group: "Camada", defaults: ["Mod+Shift+H"] },
  { id: "view.zoomIn", label: "Aproximar", group: "Exibir", defaults: ["Mod+=", "Mod++"] },
  { id: "view.zoomOut", label: "Afastar", group: "Exibir", defaults: ["Mod+-"] },
  { id: "view.fit", label: "Ajustar à tela", group: "Exibir", defaults: ["Mod+0", "Shift+1"] },
  { id: "view.actual", label: "Tamanho real (100%)", group: "Exibir", defaults: ["Mod+1"] },
  { id: "view.rulers", label: "Mostrar/ocultar réguas", group: "Exibir", defaults: ["Mod+R"] },
  { id: "view.guides", label: "Mostrar/ocultar guias", group: "Exibir", defaults: ["Mod+;"] },
  { id: "view.snap", label: "Ligar/desligar encaixe", group: "Exibir", defaults: ["Mod+Shift+;"] },
  { id: "view.clearGuides", label: "Apagar todas as guias", group: "Exibir", defaults: [] },
  { id: "app.palette", label: "Paleta de comandos", group: "Aplicativo", defaults: ["Mod+K"] },
  { id: "app.shortcuts", label: "Atalhos de teclado", group: "Aplicativo", defaults: ["Mod+/"] },
  { id: "file.saveVersion", label: "Salvar versão", group: "Arquivo", defaults: ["Mod+S"] },
  { id: "file.exportPng", label: "Exportar PNG", group: "Arquivo", defaults: ["Mod+Shift+E"] },
  { id: "file.placeImage", label: "Inserir imagem da biblioteca", group: "Arquivo", defaults: ["Mod+Shift+K"] },
];

/** Teclas reservadas para ferramentas dos próximos marcos (não podem ser usadas em atalhos). */
export const RESERVED_TOOL_KEYS = ["B", "E", "C", "M", "L", "W", "I", "S", "[", "]"] as const;

const MODIFIER_ORDER = ["Mod", "Ctrl", "Alt", "Shift"] as const;
type Modifier = (typeof MODIFIER_ORDER)[number];

const KEY_ALIASES: Record<string, string> = {
  " ": "Space",
  Spacebar: "Space",
  Esc: "Escape",
  Del: "Delete",
  Up: "ArrowUp",
  Down: "ArrowDown",
  Left: "ArrowLeft",
  Right: "ArrowRight",
  Plus: "+",
};

function normalizeKey(key: string): string {
  const aliased = KEY_ALIASES[key] ?? key;
  return aliased.length === 1 ? aliased.toUpperCase() : aliased;
}

/** Forma canônica: modificadores na ordem Mod, Ctrl, Alt, Shift + tecla. Null se inválida. */
export function normalizeCombo(combo: string): string | null {
  const parts = combo
    .split("+")
    .map((part) => part.trim())
    .reduce<string[]>((acc, part, index, all) => {
      // "Mod++" → ["Mod", "", ""] → tecla "+".
      if (part === "" && index === all.length - 1) acc.push("+");
      else if (part !== "") acc.push(part);
      return acc;
    }, []);
  if (!parts.length) return null;
  const key = normalizeKey(parts[parts.length - 1]);
  const mods = new Set<Modifier>();
  for (const raw of parts.slice(0, -1)) {
    const mod = (raw === "Cmd" || raw === "Meta" || raw === "⌘" ? "Mod" : raw === "Control" ? "Ctrl" : raw === "Option" ? "Alt" : raw) as Modifier;
    if (!MODIFIER_ORDER.includes(mod)) return null;
    mods.add(mod);
  }
  if (["Shift", "Control", "Alt", "Meta", "Mod", "Ctrl"].includes(key)) return null;
  return [...MODIFIER_ORDER.filter((mod) => mods.has(mod)), key].join("+");
}

export type KeyLike = { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

/**
 * Combinação de um evento de teclado. No mac, ⌘ = Mod (Ctrl fica Ctrl); fora dele, Ctrl = Mod.
 * Com Shift, letras e dígitos usam o `code` físico (Shift+1 continua "1", não "!").
 */
export function eventCombo(event: KeyLike, isMac: boolean): string | null {
  let key = event.key;
  if (event.code) {
    const letter = event.code.match(/^Key([A-Z])$/);
    const digit = event.code.match(/^Digit(\d)$/);
    if (letter && (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)) key = letter[1];
    else if (digit && (event.shiftKey || event.altKey)) key = digit[1];
    else if (event.code === "Equal" && (event.ctrlKey || event.metaKey)) key = event.shiftKey ? "+" : "=";
    else if (event.code === "Minus") key = "-";
    else if (event.code === "BracketLeft") key = "[";
    else if (event.code === "BracketRight") key = "]";
    else if (event.code === "Semicolon") key = ";";
    else if (event.code === "Slash") key = "/";
  }
  const mods: string[] = [];
  if (isMac ? event.metaKey : event.ctrlKey) mods.push("Mod");
  if (isMac && event.ctrlKey) mods.push("Ctrl");
  if (event.altKey) mods.push("Alt");
  // "+" com Shift já é o próprio "+".
  if (event.shiftKey && key !== "+") mods.push("Shift");
  return normalizeCombo([...mods, key === "+" ? "Plus" : key].join("+"));
}

/** Exibição: ⌘⇧Z no mac; Ctrl+Shift+Z nos outros. */
export function formatCombo(combo: string, isMac: boolean): string {
  const parts = combo === "+" ? ["+"] : combo.endsWith("++") ? [...combo.slice(0, -2).split("+"), "+"] : combo.split("+");
  const key = parts.pop()!;
  const keyLabel: Record<string, string> = { Delete: "Del", Backspace: "⌫", Escape: "Esc", Space: "Espaço", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };
  const label = keyLabel[key] ?? key;
  if (isMac) {
    const symbol: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧" };
    return parts.map((mod) => symbol[mod] ?? mod).join("") + label;
  }
  const word: Record<string, string> = { Mod: "Ctrl", Ctrl: "Ctrl", Alt: "Alt", Shift: "Shift" };
  return [...parts.map((mod) => word[mod] ?? mod), label].join("+");
}

/** Personalização do usuário: ação → combinações (lista vazia = sem atalho). */
export type ShortcutOverrides = Partial<Record<ActionId, string[]>>;

export function bindingsFor(id: ActionId, overrides: ShortcutOverrides): string[] {
  const custom = overrides[id];
  if (custom) return custom;
  return ACTIONS.find((action) => action.id === id)?.defaults.map((combo) => normalizeCombo(combo)!) ?? [];
}

/** Mapa combinação → ação. Com conflito, vence a ação personalizada mais recente na lista. */
export function buildKeymap(overrides: ShortcutOverrides): Map<string, ActionId> {
  const map = new Map<string, ActionId>();
  for (const action of ACTIONS) {
    if (overrides[action.id]) continue;
    for (const combo of bindingsFor(action.id, overrides)) map.set(combo, action.id);
  }
  for (const action of ACTIONS) {
    if (!overrides[action.id]) continue;
    for (const combo of bindingsFor(action.id, overrides)) map.set(combo, action.id);
  }
  return map;
}

export type ComboCheck = { ok: true; combo: string } | { ok: false; reason: string };

/** Valida uma combinação nova para `id`. Conflito com outra ação vira motivo de recusa. */
export function checkCombo(raw: string, id: ActionId, overrides: ShortcutOverrides): ComboCheck {
  const combo = normalizeCombo(raw);
  if (!combo) return { ok: false, reason: "Combinação inválida." };
  const key = combo.split("+").pop()!;
  const plain = combo === key || combo === `Shift+${key}`;
  if (plain && (RESERVED_TOOL_KEYS as readonly string[]).includes(key)) return { ok: false, reason: `"${key}" está reservada para uma ferramenta dos próximos marcos.` };
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(key) && plain) return { ok: false, reason: "Teclas de navegação (Espaço, setas, Tab) são fixas." };
  for (const action of ACTIONS) {
    if (action.id === id) continue;
    if (bindingsFor(action.id, overrides).includes(combo)) return { ok: false, reason: `Já usado em "${action.label}".` };
  }
  return { ok: true, combo };
}

export function sanitizeOverrides(value: unknown): ShortcutOverrides {
  if (!value || typeof value !== "object") return {};
  const out: ShortcutOverrides = {};
  for (const action of ACTIONS) {
    const list = (value as Record<string, unknown>)[action.id];
    if (!Array.isArray(list)) continue;
    const combos = list.map((item) => (typeof item === "string" ? normalizeCombo(item) : null)).filter((combo): combo is string => !!combo);
    out[action.id] = [...new Set(combos)].slice(0, 3);
  }
  return out;
}
