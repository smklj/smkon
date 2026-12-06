"use client";

/**
 * Projetos do editor: criar a partir de um formato social ou template oficial, abrir um
 * projeto salvo neste navegador ou na nuvem do workspace (M2.2), importar/baixar o JSON
 * canônico do documento.
 */
import { useEffect, useRef, useState } from "react";
import type { CloudProjectMeta } from "@/lib/studio/cloud/types";
import { sourceOptions, type SourceOption } from "@/lib/studio/workspace/sources";
import type { ProjectSummary } from "@/lib/studio/workspace/storage";
import { formatVersionTime } from "@/lib/studio/workspace/versions";

/** Ligação com a nuvem do workspace (ausente = editor sem sessão, só navegador). */
export type ProjectsCloud = {
  organizationId: string;
  load: () => Promise<CloudProjectMeta[]>;
  onOpen: (project: CloudProjectMeta) => void;
  canArchive: (project: CloudProjectMeta) => boolean;
  onArchive: (id: string) => Promise<void>;
};

type Props = {
  currentId: string | null;
  loadList: () => Promise<ProjectSummary[]>;
  onCreate: (sourceId: string) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onImport: (file: File) => void;
  onClose: () => void;
  cloud?: ProjectsCloud | null;
};

function cloudBadge(project: ProjectSummary, organizationId: string | null): { text: string; tone: string } {
  if (!organizationId || project.cloudVersion === null) return { text: "só neste navegador", tone: "neutro" };
  if (project.cloudOrganizationId !== organizationId) return { text: "de outro workspace", tone: "neutro" };
  return project.cloudPending ? { text: "na fila da nuvem", tone: "andamento" } : { text: `na nuvem · v${project.cloudVersion}`, tone: "ok" };
}

function CloudList({ cloud, currentId }: { cloud: ProjectsCloud; currentId: string | null }) {
  const [projects, setProjects] = useState<CloudProjectMeta[] | null>(null);
  const [error, setError] = useState("");
  const [confirmArchive, setConfirmArchive] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    cloud
      .load()
      .then((list) => alive && setProjects(list))
      .catch((reason: unknown) => alive && setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      alive = false;
    };
  }, [cloud]);
  return (
    <div className="ws-projects-body" role="tabpanel">
      {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
      {!projects && !error ? <p className="muted">Lendo os projetos da nuvem…</p> : null}
      {projects && !projects.length ? <p className="muted">Nenhum projeto na nuvem deste workspace ainda. Projetos abertos no editor sobem sozinhos.</p> : null}
      {projects?.length ? (
        <ul className="ws-project-list">
          {projects.map((project) => (
            <li key={project.id} className={project.id === currentId ? "current" : undefined}>
              <button type="button" className="ws-project-open" onClick={() => cloud.onOpen(project)} disabled={project.id === currentId}>
                <strong>{project.name}</strong>
                <span>
                  {project.width}×{project.height} · v{project.version} · editado {formatVersionTime(Date.parse(project.updatedAt))}
                  {project.updatedByMe ? " por você" : " por outro membro"}
                  {project.id === currentId ? " · aberto" : ""}
                </span>
              </button>
              {project.id !== currentId && cloud.canArchive(project) ? (
                confirmArchive === project.id ? (
                  <span className="ws-confirm">
                    Arquivar para todos?
                    <button
                      type="button"
                      className="ws-btn ws-btn-danger"
                      onClick={() => {
                        void cloud
                          .onArchive(project.id)
                          .then(() => {
                            setConfirmArchive(null);
                            setProjects((list) => list?.filter((item) => item.id !== project.id) ?? null);
                          })
                          .catch((reason: unknown) => {
                            setConfirmArchive(null);
                            setError(`Não foi possível arquivar: ${reason instanceof Error ? reason.message : String(reason)}`);
                          });
                      }}
                    >
                      Arquivar
                    </button>
                    <button type="button" className="ws-btn ws-btn-ghost" onClick={() => setConfirmArchive(null)}>
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button type="button" className="ws-btn ws-btn-ghost" onClick={() => setConfirmArchive(project.id)} aria-label={`Arquivar ${project.name} na nuvem`}>
                    Arquivar
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function ProjectsDialog({ currentId, loadList, onCreate, onOpen, onDelete, onImport, onClose, cloud = null }: Props) {
  const [tab, setTab] = useState<"novo" | "recentes" | "nuvem">("novo");
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const options = sourceOptions();
  const groups = [...new Set(options.map((option) => option.group))];

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  useEffect(() => {
    if (tab !== "recentes") return;
    let alive = true;
    loadList()
      .then((list) => alive && setProjects(list))
      .catch((reason: unknown) => alive && setError(reason instanceof Error ? reason.message : String(reason)));
    return () => {
      alive = false;
    };
  }, [tab, loadList]);

  return (
    <div className="ws-modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="ws-dialog ws-projects" role="dialog" aria-modal="true" aria-labelledby="ws-projects-title" onKeyDown={(event) => event.key === "Escape" && onClose()}>
        <header className="ws-dialog-head">
          <h2 id="ws-projects-title">Projetos</h2>
          <div className="ws-tabs" role="tablist" aria-label="Projetos">
            <button ref={firstRef} type="button" role="tab" aria-selected={tab === "novo"} onClick={() => setTab("novo")}>
              Novo
            </button>
            <button type="button" role="tab" aria-selected={tab === "recentes"} onClick={() => setTab("recentes")}>
              Neste navegador
            </button>
            {cloud ? (
              <button type="button" role="tab" aria-selected={tab === "nuvem"} onClick={() => setTab("nuvem")}>
                Na nuvem
              </button>
            ) : null}
          </div>
          <button type="button" className="ws-btn" onClick={onClose}>
            Fechar
          </button>
        </header>
        {tab === "novo" ? (
          <div className="ws-projects-body" role="tabpanel">
            {groups.map((group) => (
              <section key={group}>
                <h3>{group}</h3>
                <ul className="ws-source-grid">
                  {options
                    .filter((option) => option.group === group)
                    .map((option: SourceOption) => (
                      <li key={option.id}>
                        <button type="button" onClick={() => onCreate(option.id)}>
                          <strong>{option.label}</strong>
                          <span>{option.detail}</span>
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
            <section>
              <h3>Arquivo</h3>
              <label className="ws-btn ws-file">
                Importar documento (.json)
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) onImport(file);
                  }}
                />
              </label>
            </section>
          </div>
        ) : tab === "nuvem" && cloud ? (
          <CloudList cloud={cloud} currentId={currentId} />
        ) : (
          <div className="ws-projects-body" role="tabpanel">
            {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
            {!projects && !error ? <p className="muted">Lendo os projetos…</p> : null}
            {projects && !projects.length ? <p className="muted">Nenhum projeto salvo neste navegador ainda.</p> : null}
            {projects?.length ? (
              <ul className="ws-project-list">
                {projects.map((project) => (
                  <li key={project.id} className={project.id === currentId ? "current" : undefined}>
                    <button type="button" className="ws-project-open" onClick={() => onOpen(project.id)} disabled={project.id === currentId}>
                      <strong>{project.name}</strong>
                      <span>
                        {project.width}×{project.height} · editado {formatVersionTime(project.updatedAt)}
                        {project.id === currentId ? " · aberto" : ""}
                      </span>
                      <span className={`ws-badge ws-badge-${cloudBadge(project, cloud?.organizationId ?? null).tone}`}>{cloudBadge(project, cloud?.organizationId ?? null).text}</span>
                    </button>
                    {project.id !== currentId ? (
                      confirmDelete === project.id ? (
                        <span className="ws-confirm">
                          {project.cloudVersion === null
                            ? "Apagar com as versões?"
                            : project.cloudPending || project.pendingVersions > 0
                              ? `Apagar daqui? O que não subiu se perde${project.pendingVersions ? ` (inclui ${project.pendingVersions} versão(ões) na fila)` : ""}.`
                              : "Apagar deste navegador? (na nuvem continua)"}
                          <button
                            type="button"
                            className="ws-btn ws-btn-danger"
                            onClick={() => {
                              void onDelete(project.id)
                                .then(() => {
                                  setConfirmDelete(null);
                                  setProjects((list) => list?.filter((item) => item.id !== project.id) ?? null);
                                })
                                .catch((reason: unknown) => {
                                  setConfirmDelete(null);
                                  setError(`Não foi possível apagar: ${reason instanceof Error ? reason.message : String(reason)}`);
                                });
                            }}
                          >
                            Apagar
                          </button>
                          <button type="button" className="ws-btn ws-btn-ghost" onClick={() => setConfirmDelete(null)}>
                            Cancelar
                          </button>
                        </span>
                      ) : (
                        <button type="button" className="ws-btn ws-btn-ghost" onClick={() => setConfirmDelete(project.id)} aria-label={`Apagar ${project.name}`}>
                          Apagar
                        </button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
