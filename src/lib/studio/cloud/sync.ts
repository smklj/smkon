/**
 * Fila de sincronização do Editor PRO com a nuvem (M2.2). Pura: armazenamento local,
 * transporte, relógio e temporizador são injetados (no navegador: IndexedDB, Server Actions,
 * Date.now e setTimeout; nos testes: implementações em memória).
 *
 * Modelo "local primeiro":
 * - Cada gravação local sobe `rev` do projeto. O vínculo com a nuvem (`cloud`) guarda a
 *   versão da nuvem e o `rev` que ela contém. `rev !== cloud.syncedRev` = há o que enviar,
 *   e isso sobrevive a recarregar a página ou ficar offline (a fila é o próprio IndexedDB).
 * - Envio com concorrência otimista: a base é `cloud.version`. Se outra aba ou dispositivo
 *   gravou antes, a nuvem recusa (conflito) e o editor mostra as duas e o usuário escolhe.
 * - Versões nomeadas/automáticas entram numa caixa de saída e sobem depois do projeto,
 *   com o mesmo uid (reenvio é idempotente no banco).
 * - Falha de rede, taxa ou limite: tenta de novo com espera crescente (2 s → 60 s).
 *   Falta de permissão, projeto arquivado ou de outro workspace: para e explica.
 */
import { cloudFailure, reactionTo } from "./schema.ts";
import type { CloudApi, CloudErrorCode, CloudFailure, CloudProject, CloudResult, CloudSaveInput } from "./types.ts";
import type { Guide } from "../workspace/rulers.ts";
import type { VersionKind } from "../workspace/versions.ts";

export type CloudLink = { organizationId: string; version: number; syncedRev: number; syncedAt: number };

/**
 * Linhagem do documento que ESTA aba tem na memória. O IndexedDB é compartilhado entre abas:
 * se outra aba gravou o mesmo projeto desde a última gravação desta, o documento desta aba
 * não descende do que está na linha, e sim da versão da nuvem que esta aba conhecia
 * (`cloudVersion`). `from..rev` são os revs gravados por esta aba nessa linhagem.
 */
export type TabLineage = { from: number; rev: number; cloudVersion: number | null };

/**
 * Gravação local de uma aba: novo rev e o vínculo que a linha deve ter. Sem outra aba no meio,
 * o vínculo segue igual. Com outra aba no meio, a base passa a ser a versão que esta aba
 * conhecia, e o envio vai revelar o conflito na nuvem em vez de gravar por cima em silêncio.
 */
export function localWrite(existing: { rev: number; cloud?: CloudLink } | undefined, tab: TabLineage | null): { rev: number; cloud?: CloudLink; tab: TabLineage } {
  const rev = (existing?.rev ?? 0) + 1;
  const sameLineage = !existing || !tab || existing.rev === tab.rev;
  if (sameLineage) {
    const continued = Boolean(existing && tab && existing.rev === tab.rev);
    return { rev, cloud: existing?.cloud, tab: { from: continued ? tab!.from : rev, rev, cloudVersion: tab?.cloudVersion ?? existing?.cloud?.version ?? null } };
  }
  const cloud = existing.cloud ? { ...existing.cloud, version: tab.cloudVersion ?? 0, syncedRev: -1 } : undefined;
  return { rev, cloud, tab: { from: rev, rev, cloudVersion: tab.cloudVersion } };
}

/** A nuvem confirmou o rev `rev` na versão `version`: se ele é desta aba, a base dela avança. */
export function lineageAfterSync(tab: TabLineage, rev: number, version: number): TabLineage {
  return rev >= tab.from && rev <= tab.rev ? { ...tab, cloudVersion: version } : tab;
}

export type SyncRow = { id: string; name: string; doc: string; guides: Guide[]; rev: number; cloud?: CloudLink; cloudStopped?: string };

export type OutboxEntry = { uid: string; projectId: string; kind: VersionKind; label: string; doc: string; createdAt: number };

export interface SyncStore {
  loadForSync(id: string): Promise<SyncRow | null>;
  /** Grava o vínculo sem mexer no resto da linha (outra aba pode ter gravado o documento). */
  setLink(id: string, link: CloudLink): Promise<void>;
  setStopped(id: string, reason: string | null): Promise<void>;
  /** Projetos deste workspace com alteração não enviada (ou nunca enviados, se abertos com a nuvem ligada). */
  listPending(organizationId: string): Promise<string[]>;
  outboxFor(projectId: string): Promise<OutboxEntry[]>;
  removeOutbox(uid: string): Promise<void>;
}

export type SyncStatus =
  | { state: "local"; reason: string }
  | { state: "pendente" }
  | { state: "enviando" }
  | { state: "sincronizado"; at: number; version: number; rev: number }
  | { state: "offline"; retryAt: number; attempt: number; message: string }
  | { state: "conflito"; remote: CloudProject }
  | { state: "parado"; message: string };

export type SyncDeps = {
  api: Pick<CloudApi, "save" | "saveVersion" | "get">;
  store: SyncStore;
  organizationId: string;
  canWrite: boolean;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  isOnline: () => boolean;
  onStatus: (projectId: string, status: SyncStatus) => void;
  /** A nuvem tem uma versão mais nova e aqui não há nada pendente: o editor aplica. */
  onRemoteNewer?: (projectId: string, project: CloudProject) => void;
  /** Versões da caixa de saída subiram (o painel de versões atualiza as marcas). */
  onVersionsUploaded?: (projectId: string, count: number) => void;
};

/** Espera depois da última gravação local antes de enviar (junta rajadas de autosave). */
export const CLOUD_DEBOUNCE_MS = 2500;
export const CLOUD_RETRY_MIN_MS = 2000;
export const CLOUD_RETRY_MAX_MS = 60_000;

export function retryDelay(attempt: number): number {
  return Math.min(CLOUD_RETRY_MAX_MS, CLOUD_RETRY_MIN_MS * 2 ** Math.max(0, attempt - 1));
}

export function isPending(row: Pick<SyncRow, "rev" | "cloud">): boolean {
  return !row.cloud || row.cloud.syncedRev !== row.rev;
}

/** Chamada de rede que rejeitou (offline, servidor fora): vira falha "erro", que tenta de novo. */
async function call<T extends object>(promise: () => Promise<CloudResult<T>>): Promise<CloudResult<T>> {
  try {
    return await promise();
  } catch (error) {
    return cloudFailure("erro", `Sem conexão com a nuvem (${error instanceof Error ? error.message : String(error)}).`);
  }
}

type Slot = { timer: unknown; running: Promise<void> | null; again: boolean; attempt: number; status: SyncStatus | null };

export class CloudSync {
  private readonly deps: SyncDeps;
  private readonly slots = new Map<string, Slot>();
  private disposed = false;

  constructor(deps: SyncDeps) {
    this.deps = deps;
  }

  private slot(id: string): Slot {
    let slot = this.slots.get(id);
    if (!slot) {
      slot = { timer: null, running: null, again: false, attempt: 0, status: null };
      this.slots.set(id, slot);
    }
    return slot;
  }

  status(id: string): SyncStatus | null {
    return this.slots.get(id)?.status ?? null;
  }

  private emit(id: string, status: SyncStatus): void {
    this.slot(id).status = status;
    if (!this.disposed) this.deps.onStatus(id, status);
  }

  private arm(id: string, ms: number): void {
    const slot = this.slot(id);
    if (slot.timer !== null) this.deps.clearTimer(slot.timer);
    slot.timer = this.deps.setTimer(() => {
      slot.timer = null;
      void this.push(id);
    }, ms);
  }

  /** Depois de cada gravação local: envia em CLOUD_DEBOUNCE_MS (ou agora, com `immediate`). */
  request(id: string, immediate = false): void {
    if (this.disposed) return;
    const slot = this.slot(id);
    if (slot.status?.state === "conflito" || slot.status?.state === "parado") {
      // Conflito ou parada que ficou de quando o projeto não estava aberto: mostra de novo.
      this.emit(id, slot.status);
      return;
    }
    if (!this.deps.canWrite) {
      this.emit(id, { state: "local", reason: "Seu papel neste workspace só lê projetos na nuvem: as edições ficam neste navegador." });
      return;
    }
    if (slot.status?.state !== "enviando" && slot.status?.state !== "offline") this.emit(id, { state: "pendente" });
    if (immediate) void this.push(id);
    else this.arm(id, CLOUD_DEBOUNCE_MS);
  }

  /** Envia agora e espera terminar (ao trocar de projeto ou esconder a aba). */
  async flush(id: string): Promise<void> {
    await this.push(id);
  }

  /** Voltou a conexão ou a página abriu: envia tudo que ficou pendente neste workspace. */
  async resumeAll(): Promise<void> {
    if (this.disposed || !this.deps.canWrite) return;
    const ids = await this.deps.store.listPending(this.deps.organizationId);
    for (const id of ids) {
      const slot = this.slot(id);
      slot.attempt = 0;
      await this.push(id);
    }
  }

  /** Tira o projeto do estado "parado" (ex.: o usuário pediu para tentar de novo). */
  async retry(id: string): Promise<void> {
    await this.deps.store.setStopped(id, null);
    const slot = this.slot(id);
    slot.status = null;
    slot.attempt = 0;
    await this.push(id);
  }

  private push(id: string): Promise<void> {
    const slot = this.slot(id);
    if (slot.running) {
      slot.again = true;
      return slot.running;
    }
    if (slot.timer !== null) {
      this.deps.clearTimer(slot.timer);
      slot.timer = null;
    }
    slot.running = this.pushOnce(id).finally(() => {
      slot.running = null;
      if (slot.again && !this.disposed) {
        slot.again = false;
        void this.push(id);
      }
    });
    return slot.running;
  }

  private async pushOnce(id: string): Promise<void> {
    if (this.disposed) return;
    const { store, organizationId } = this.deps;
    const slot = this.slot(id);
    if (slot.status?.state === "conflito") {
      this.emit(id, slot.status);
      return;
    }
    const row = await store.loadForSync(id);
    if (!row) return;
    if (!this.deps.canWrite) {
      this.emit(id, { state: "local", reason: "Seu papel neste workspace só lê projetos na nuvem: as edições ficam neste navegador." });
      return;
    }
    if (row.cloudStopped) {
      this.emit(id, { state: "parado", message: row.cloudStopped });
      return;
    }
    if (row.cloud && row.cloud.organizationId !== organizationId) {
      this.emit(id, { state: "local", reason: "Projeto de outro workspace: fica só neste navegador enquanto este workspace estiver ativo." });
      return;
    }
    if (!this.deps.isOnline()) {
      this.emit(id, { state: "offline", retryAt: 0, attempt: slot.attempt, message: "Sem internet: as alterações ficam na fila deste navegador e sobem quando a conexão voltar." });
      return;
    }
    if (!isPending(row)) {
      const drained = await this.drainOutbox(id);
      if (drained) this.emit(id, { state: "sincronizado", at: row.cloud!.syncedAt, version: row.cloud!.version, rev: row.cloud!.syncedRev });
      return;
    }

    this.emit(id, { state: "enviando" });
    const input: CloudSaveInput = { id, organizationId, name: row.name, document: row.doc, guides: row.guides, baseVersion: row.cloud?.version ?? 0 };
    const result = await call(() => this.deps.api.save(input));
    if (this.disposed) return;
    if (result.ok) {
      const link: CloudLink = { organizationId, version: result.version, syncedRev: row.rev, syncedAt: this.deps.now() };
      await store.setLink(id, link);
      slot.attempt = 0;
      const drained = await this.drainOutbox(id);
      // Outra gravação local chegou enquanto enviava: a linha tem rev novo, envia de novo.
      const after = await store.loadForSync(id);
      if (after && isPending(after)) {
        slot.again = true;
        this.emit(id, { state: "pendente" });
        return;
      }
      if (drained) this.emit(id, { state: "sincronizado", at: link.syncedAt, version: link.version, rev: link.syncedRev });
      return;
    }
    await this.handleFailure(id, result);
  }

  private async handleFailure(id: string, failure: CloudFailure): Promise<void> {
    const reaction = reactionTo(failure.code);
    if (reaction === "conflito") {
      const remote = await call(() => this.deps.api.get(id));
      if (remote.ok && remote.project) {
        this.emit(id, { state: "conflito", remote: remote.project });
        return;
      }
      if (!remote.ok && reactionTo(remote.code) === "parar") {
        await this.stop(id, remote.message, remote.code);
        return;
      }
      // Não conseguiu baixar a versão da nuvem: tenta o ciclo de novo mais tarde.
      this.scheduleRetry(id, remote.ok ? "A nuvem não devolveu o projeto." : remote.message);
      return;
    }
    if (reaction === "tentar_de_novo") {
      this.scheduleRetry(id, failure.message);
      return;
    }
    await this.stop(id, failure.message, failure.code);
  }

  private scheduleRetry(id: string, message: string): void {
    const slot = this.slot(id);
    slot.attempt += 1;
    const wait = retryDelay(slot.attempt);
    this.emit(id, { state: "offline", retryAt: this.deps.now() + wait, attempt: slot.attempt, message });
    this.arm(id, wait);
  }

  /**
   * Para de enviar este projeto. Só "arquivado" e "não encontrado" ficam gravados no IndexedDB
   * (valem para sempre); sessão expirada, migration ainda não aplicada, workspace trocado,
   * travas ou falta de permissão valem só até recarregar a página ou "Tentar de novo".
   */
  private async stop(id: string, message: string, code: CloudErrorCode): Promise<void> {
    if (code === "arquivado" || code === "nao_encontrado") await this.deps.store.setStopped(id, message);
    this.emit(id, { state: "parado", message });
  }

  /** Sobe as versões da caixa de saída deste projeto. false = parou numa falha (já tratada). */
  private async drainOutbox(id: string): Promise<boolean> {
    const entries = await this.deps.store.outboxFor(id);
    let uploaded = 0;
    const report = () => {
      if (uploaded && !this.disposed) this.deps.onVersionsUploaded?.(id, uploaded);
    };
    for (const entry of entries.sort((a, b) => a.createdAt - b.createdAt)) {
      const result = await call(() => this.deps.api.saveVersion({ id: entry.uid, projectId: entry.projectId, kind: entry.kind, label: entry.label, document: entry.doc }));
      if (this.disposed) return false;
      if (result.ok) {
        await this.deps.store.removeOutbox(entry.uid);
        uploaded += 1;
        continue;
      }
      if (result.code === "invalido") {
        // Versão que o servidor nunca vai aceitar: sai da fila para não travar as outras.
        await this.deps.store.removeOutbox(entry.uid);
        continue;
      }
      report();
      await this.handleFailure(id, result.code === "conflito" ? cloudFailure("erro") : result);
      return false;
    }
    report();
    return true;
  }

  /**
   * Ao abrir o projeto ou voltar para a aba: se não há nada pendente aqui e a nuvem tem
   * versão mais nova, entrega ao editor; se há pendência, envia (e o conflito aparece, se houver).
   */
  async checkRemote(id: string, knownVersion?: number | null): Promise<void> {
    if (this.disposed) return;
    const row = await this.deps.store.loadForSync(id);
    if (!row?.cloud || row.cloudStopped || row.cloud.organizationId !== this.deps.organizationId) return;
    if (!this.deps.isOnline()) return;
    if (isPending(row)) {
      if (this.deps.canWrite) await this.push(id);
      return;
    }
    // A aba pode estar com um documento mais antigo que a linha (outra aba gravou e enviou):
    // compara com a versão que ESTA aba conhece.
    const known = Math.min(row.cloud.version, knownVersion ?? row.cloud.version);
    const result = await call(() => this.deps.api.get(id, known));
    if (this.disposed) return;
    if (!result.ok) {
      if (result.code === "arquivado" || result.code === "nao_encontrado") await this.stop(id, result.message, result.code);
      return;
    }
    if (result.project) this.deps.onRemoteNewer?.(id, result.project);
    else if (!this.slot(id).status || this.slot(id).status?.state === "sincronizado") this.emit(id, { state: "sincronizado", at: row.cloud.syncedAt, version: row.cloud.version, rev: row.cloud.syncedRev });
  }

  /**
   * Conflito resolvido com "manter a minha": a versão da nuvem fica guardada como versão
   * "conflito" (dá para voltar a ela) e a minha é enviada sobre a versão atual da nuvem.
   */
  async keepMine(id: string, remote: CloudProject, versionUid: string, label: string): Promise<void> {
    const saved = await call(() => this.deps.api.saveVersion({ id: versionUid, projectId: id, kind: "conflito", label, document: remote.document }));
    if (!saved.ok && reactionTo(saved.code) !== "parar") {
      this.emit(id, { state: "conflito", remote });
      throw new Error(saved.message);
    }
    const row = await this.deps.store.loadForSync(id);
    if (!row) return;
    await this.deps.store.setLink(id, { organizationId: this.deps.organizationId, version: remote.version, syncedRev: -1, syncedAt: this.deps.now() });
    this.slot(id).status = null;
    await this.push(id);
    const after = this.slot(id).status;
    if (after?.state === "parado") {
      // Ex.: a minha versão desfaz uma mudança de marca feita por owner/admin na nuvem. O
      // conflito volta a aparecer, com o motivo, para escolher outra saída.
      this.emit(id, { state: "conflito", remote });
      throw new Error(`${after.message} Use “Usar a da nuvem” ou “Manter as duas”.`);
    }
  }

  /**
   * Conflito resolvido com "usar a da nuvem" (ou projeto aberto/atualizado a partir dela):
   * o editor já gravou o documento remoto localmente em `rev`; o vínculo passa a apontar para
   * a versão remota, sem nada pendente.
   */
  async adoptRemote(id: string, remote: Pick<CloudProject, "version">, rev: number): Promise<void> {
    const link: CloudLink = { organizationId: this.deps.organizationId, version: remote.version, syncedRev: rev, syncedAt: this.deps.now() };
    await this.deps.store.setLink(id, link);
    await this.deps.store.setStopped(id, null);
    this.slot(id).attempt = 0;
    this.emit(id, { state: "sincronizado", at: link.syncedAt, version: link.version, rev });
    void this.push(id);
  }

  /** O projeto saiu do editor (trocou de projeto): para de agendar envios dele. */
  forget(id: string): void {
    const slot = this.slots.get(id);
    if (slot?.timer != null) this.deps.clearTimer(slot.timer);
    if (slot && !slot.running) this.slots.delete(id);
  }

  dispose(): void {
    this.disposed = true;
    for (const slot of this.slots.values()) if (slot.timer !== null) this.deps.clearTimer(slot.timer);
    this.slots.clear();
  }
}
