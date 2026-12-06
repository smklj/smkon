/**
 * Política de versões do projeto (M2), pura: quando gravar uma versão automática e quais
 * versões antigas apagar. A gravação em si fica em storage.ts (IndexedDB).
 */

export type VersionKind = "manual" | "auto" | "restauracao" | "conflito";

export const VERSION_KINDS: readonly VersionKind[] = ["manual", "auto", "restauracao", "conflito"];

/**
 * Versão de um projeto. `uid` é gerado no navegador e é o mesmo no IndexedDB e na nuvem
 * (M2.2), então a mesma versão nunca aparece duas vezes. `local`/`cloud` dizem onde ela está.
 */
export type VersionMeta = { uid: string; savedAt: number; kind: VersionKind; label: string; bytes: number; local: boolean; cloud: boolean };

/** Mesma política no navegador e no banco (studio_save_version). */
export const VERSION_LIMITS = { manual: 50, auto: 30, restauracao: 10, conflito: 10 } as const;

/** Versão automática a cada 5 min de edição (só se houve mudança desde a última). */
export const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000;

/** Atraso do autosave depois da última edição. */
export const AUTOSAVE_DELAY_MS = 800;

export function shouldAutoVersion(lastVersionAt: number | null, now: number, changedSinceVersion: boolean): boolean {
  if (!changedSinceVersion) return false;
  return lastVersionAt === null || now - lastVersionAt >= AUTO_VERSION_INTERVAL_MS;
}

type PrunableVersion = Pick<VersionMeta, "uid" | "savedAt" | "kind">;

const newestFirst = (a: PrunableVersion, b: PrunableVersion) => b.savedAt - a.savedAt || (a.uid < b.uid ? 1 : a.uid > b.uid ? -1 : 0);

/** Uids a apagar: mantém as N mais recentes de cada tipo. */
export function versionsToPrune(versions: readonly PrunableVersion[], limits: Record<VersionKind, number> = VERSION_LIMITS): string[] {
  const drop: string[] = [];
  for (const kind of Object.keys(limits) as VersionKind[]) {
    const ofKind = versions.filter((version) => version.kind === kind).sort(newestFirst);
    for (const version of ofKind.slice(limits[kind])) drop.push(version.uid);
  }
  return drop;
}

/**
 * Junta as versões do navegador e da nuvem pelo uid (a mesma versão vira uma linha só,
 * marcada nos dois lugares), da mais nova para a mais antiga.
 */
export function mergeVersions(local: readonly VersionMeta[], cloud: readonly VersionMeta[]): VersionMeta[] {
  const byUid = new Map<string, VersionMeta>();
  for (const version of local) byUid.set(version.uid, { ...version, local: true });
  for (const version of cloud) {
    const known = byUid.get(version.uid);
    byUid.set(version.uid, known ? { ...known, cloud: true } : { ...version, cloud: true });
  }
  return [...byUid.values()].sort(newestFirst);
}

export function formatVersionTime(savedAt: number, now = Date.now()): string {
  const date = new Date(savedAt);
  const today = new Date(now);
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `hoje, ${time}`;
  return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, ${time}`;
}
