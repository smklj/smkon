/**
 * Histórico do editor (M2): desfazer/refazer ilimitado em número de passos, limitado só
 * por memória (os passos mais antigos saem quando o total estimado passa do teto). Cada
 * passo é um StudioCommand; o documento depois de cada comando é validado (o editor
 * nunca fica com um documento que o servidor recusaria). Imutável e puro.
 */
import type { StudioDocument } from "../document/types.ts";
import type { StudioCommand } from "./commands.ts";

export type HistoryEntry = { id: number; command: StudioCommand; at: number };

export type CommandHistory = {
  doc: StudioDocument;
  /** Passos feitos, do mais antigo ao mais recente. */
  done: HistoryEntry[];
  /** Passos desfeitos, do mais recente desfeito (próximo a refazer) ao mais antigo. */
  undone: HistoryEntry[];
  bytes: number;
  /** Passos antigos descartados por memória. */
  dropped: number;
  nextId: number;
  /** Estado na abertura (ponto zero do painel de histórico). */
  baseLabel: string;
};

export type HistoryOptions = {
  /** Teto de memória do histórico (bytes estimados). */
  limitBytes?: number;
  /** Janela para fundir comandos com a mesma `mergeKey`. */
  mergeWindowMs?: number;
  now?: number;
  /** Validação do documento resultante (parseStudioDocument no editor). */
  validate?: (doc: StudioDocument) => StudioDocument;
};

export const DEFAULT_HISTORY_LIMIT_BYTES = 64 * 1024 * 1024;
export const DEFAULT_MERGE_WINDOW_MS = 1200;

export function createHistory(doc: StudioDocument, baseLabel = "Documento aberto"): CommandHistory {
  return { doc, done: [], undone: [], bytes: 0, dropped: 0, nextId: 1, baseLabel };
}

function sum(entries: readonly HistoryEntry[]): number {
  return entries.reduce((total, entry) => total + entry.command.bytes, 0);
}

function trim(history: CommandHistory, limit: number): CommandHistory {
  if (history.bytes <= limit || history.done.length <= 1) return history;
  const done = [...history.done];
  let bytes = history.bytes;
  let dropped = history.dropped;
  // Sempre fica pelo menos o último passo (desfazer o que acabou de acontecer).
  while (bytes > limit && done.length > 1) {
    bytes -= done.shift()!.command.bytes;
    dropped++;
  }
  return { ...history, done, bytes, dropped };
}

/**
 * Executa um comando. Lança erro (sem mudar o histórico) se o comando falhar ou o
 * documento resultante for inválido.
 */
export function execute(history: CommandHistory, command: StudioCommand, options: HistoryOptions = {}): CommandHistory {
  const now = options.now ?? Date.now();
  const validate = options.validate ?? ((doc: StudioDocument) => doc);
  const limit = options.limitBytes ?? DEFAULT_HISTORY_LIMIT_BYTES;
  const windowMs = options.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS;
  const doc = validate(command.apply(history.doc));
  const last = history.done.at(-1);
  const canMerge = last && !history.undone.length && command.mergeKey && last.command.mergeKey === command.mergeKey && now - last.at <= windowMs;
  if (canMerge) {
    const merged = last.command.merge?.(command);
    if (merged) {
      const done = [...history.done.slice(0, -1), { id: last.id, command: merged, at: now }];
      return trim({ ...history, doc, done, undone: [], bytes: history.bytes - last.command.bytes + merged.bytes }, limit);
    }
  }
  const done = [...history.done, { id: history.nextId, command, at: now }];
  return trim({ ...history, doc, done, undone: [], bytes: sum(done), nextId: history.nextId + 1 }, limit);
}

export function canUndo(history: CommandHistory): boolean {
  return history.done.length > 0;
}

export function canRedo(history: CommandHistory): boolean {
  return history.undone.length > 0;
}

export function undo(history: CommandHistory, options: Pick<HistoryOptions, "validate"> = {}): CommandHistory {
  const last = history.done.at(-1);
  if (!last) return history;
  const validate = options.validate ?? ((doc: StudioDocument) => doc);
  const doc = validate(last.command.revert(history.doc));
  const done = history.done.slice(0, -1);
  return { ...history, doc, done, undone: [last, ...history.undone], bytes: sum(done) };
}

export function redo(history: CommandHistory, options: Pick<HistoryOptions, "validate" | "now"> = {}): CommandHistory {
  const [next, ...rest] = history.undone;
  if (!next) return history;
  const validate = options.validate ?? ((doc: StudioDocument) => doc);
  const doc = validate(next.command.apply(history.doc));
  // O passo refeito não funde com nada: ganha um instante antigo.
  const done = [...history.done, { ...next, at: -Infinity }];
  return { ...history, doc, done, undone: rest, bytes: sum(done) };
}

/** Vai para o estado depois de `doneCount` passos (0 = documento aberto), desfazendo ou refazendo. */
export function jumpTo(history: CommandHistory, doneCount: number, options: Pick<HistoryOptions, "validate"> = {}): CommandHistory {
  const target = Math.max(0, Math.min(history.done.length + history.undone.length, doneCount));
  let current = history;
  while (current.done.length > target) current = undo(current, options);
  while (current.done.length < target) current = redo(current, options);
  return current;
}

/** Linhas do painel de histórico: estado inicial + passos feitos + passos desfeitos (esmaecidos). */
export function historyRows(history: CommandHistory): Array<{ key: string; label: string; doneCount: number; state: "base" | "feito" | "atual" | "desfeito" }> {
  const rows: Array<{ key: string; label: string; doneCount: number; state: "base" | "feito" | "atual" | "desfeito" }> = [
    { key: "base", label: history.dropped ? `${history.baseLabel} (+${history.dropped} passos antigos liberados)` : history.baseLabel, doneCount: 0, state: history.done.length ? "base" : "atual" },
  ];
  history.done.forEach((entry, index) => {
    rows.push({ key: `d${entry.id}`, label: entry.command.label, doneCount: index + 1, state: index === history.done.length - 1 ? "atual" : "feito" });
  });
  history.undone.forEach((entry, index) => {
    rows.push({ key: `u${entry.id}`, label: entry.command.label, doneCount: history.done.length + index + 1, state: "desfeito" });
  });
  return rows;
}
