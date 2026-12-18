/**
 * Projetos do Editor PRO na nuvem (M2.2): contratos entre o editor (navegador), as Server
 * Actions e o banco (supabase/migrations/20261206120000_studio_projects.sql).
 *
 * O documento sempre viaja no texto canônico do StudioDocument v2
 * (serializeStudioDocument): validado nos dois lados, mesmo tamanho medido nos dois lados.
 */
import type { Guide } from "../workspace/rulers.ts";
import type { VersionKind } from "../workspace/versions.ts";

/** Motivos de recusa que o editor sabe tratar (cada um tem uma reação própria na fila). */
export type CloudErrorCode =
  | "conflito"
  | "sem_sessao"
  | "sem_permissao"
  | "outro_workspace"
  | "nao_encontrado"
  | "arquivado"
  | "limite"
  | "taxa"
  | "invalido"
  | "travas"
  | "nao_configurado"
  | "erro";

export type CloudFailure = { ok: false; code: CloudErrorCode; message: string };
export type CloudResult<T extends object = object> = ({ ok: true } & T) | CloudFailure;

/** Sessão da nuvem lida no servidor ao abrir a página (o servidor confere de novo a cada ação). */
export type CloudSession = {
  organizationId: string;
  userId: string;
  /** Papéis do workspace (Painel A2 acrescentou support/finance, que não editam na nuvem). */
  role: "owner" | "admin" | "analyst" | "support" | "finance" | "viewer";
};

export type CloudProjectMeta = {
  id: string;
  name: string;
  width: number;
  height: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedByMe: boolean;
  createdByMe: boolean;
};

export type CloudProject = CloudProjectMeta & { document: string; guides: Guide[] };

export type CloudVersionMeta = {
  id: string;
  kind: VersionKind;
  label: string;
  bytes: number;
  createdAt: string;
  byMe: boolean;
};

export type CloudSaveInput = {
  id: string;
  /** Workspace em que o editor foi aberto: se o ativo mudou, a gravação é recusada. */
  organizationId: string;
  name: string;
  document: string;
  guides: Guide[];
  /** Versão da nuvem em que esta edição se baseou (0 = projeto novo na nuvem). */
  baseVersion: number;
};

export type CloudVersionInput = {
  id: string;
  projectId: string;
  kind: VersionKind;
  label: string;
  document: string;
};

/**
 * O que o editor chama. Na rota real são Server Actions (src/app/(app)/studio/editor/actions.ts);
 * no harness de teste, uma implementação em memória que imita as mesmas regras.
 */
export type CloudApi = {
  session: CloudSession;
  list(): Promise<CloudResult<{ projects: CloudProjectMeta[] }>>;
  /** `ifNewerThan`: só devolve o projeto se a versão da nuvem for maior (checagem barata ao focar a aba). */
  get(id: string, ifNewerThan?: number): Promise<CloudResult<{ project: CloudProject | null }>>;
  save(input: CloudSaveInput): Promise<CloudResult<{ version: number; updatedAt: string }>>;
  saveVersion(input: CloudVersionInput): Promise<CloudResult>;
  listVersions(projectId: string): Promise<CloudResult<{ versions: CloudVersionMeta[] }>>;
  getVersion(id: string): Promise<CloudResult<{ document: string }>>;
  archive(id: string): Promise<CloudResult>;
};

export function canWriteCloud(role: CloudSession["role"]): boolean {
  return role === "owner" || role === "admin" || role === "analyst";
}

/** Arquivar: owner/admin arquivam qualquer projeto; analyst, só os que criou. */
export function canArchiveCloud(role: CloudSession["role"], createdByMe: boolean): boolean {
  return role === "owner" || role === "admin" || (role === "analyst" && createdByMe);
}
