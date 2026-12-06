/**
 * Política de versões do projeto (M2), pura: quando gravar uma versão automática e quais
 * versões antigas apagar. A gravação em si fica em storage.ts (IndexedDB).
 */

export type VersionKind = "manual" | "auto" | "restauracao";

export type VersionMeta = { id: number; savedAt: number; kind: VersionKind; label: string; bytes: number };

export const VERSION_LIMITS = { manual: 50, auto: 30, restauracao: 10 } as const;

/** Versão automática a cada 5 min de edição (só se houve mudança desde a última). */
export const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000;

/** Atraso do autosave depois da última edição. */
export const AUTOSAVE_DELAY_MS = 800;

export function shouldAutoVersion(lastVersionAt: number | null, now: number, changedSinceVersion: boolean): boolean {
  if (!changedSinceVersion) return false;
  return lastVersionAt === null || now - lastVersionAt >= AUTO_VERSION_INTERVAL_MS;
}

/** Ids a apagar: mantém as N mais recentes de cada tipo. */
export function versionsToPrune(versions: readonly VersionMeta[], limits: Record<VersionKind, number> = VERSION_LIMITS): number[] {
  const drop: number[] = [];
  for (const kind of Object.keys(limits) as VersionKind[]) {
    const ofKind = versions.filter((version) => version.kind === kind).sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
    for (const version of ofKind.slice(limits[kind])) drop.push(version.id);
  }
  return drop;
}

export function formatVersionTime(savedAt: number, now = Date.now()): string {
  const date = new Date(savedAt);
  const today = new Date(now);
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `hoje, ${time}`;
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${time}`;
}
