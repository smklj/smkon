"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  AUDIT_ENTITY_FILTERS,
  AUDIT_ENTITY_LABEL,
  AUDIT_KINDS,
  AUDIT_KIND_LABEL,
  auditQuery,
  formatAuditDate,
  formatAuditValue,
  parseAuditFilters,
  type AuditEntry,
  type AuditFilters,
  type AuditKind,
} from "@/lib/admin/audit";
import { PANEL_ROLE_LABEL, isPanelRole } from "@/lib/admin/permissions";

export type AuditMemberOption = { userId: string; email: string | null; role: string };

type Props = {
  /** Filtros vindos da URL (já validados no servidor). */
  initialFilters: AuditFilters;
  /** Pessoas para o filtro "Quem". `null` = papel sem acesso à lista de membros (Financeiro). */
  members: AuditMemberOption[] | null;
  scope: "full" | "finance";
};

type FormState = { from: string; to: string; kind: string; entity: string; actorId: string; recordId: string };

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; entries: AuditEntry[]; nextBeforeId: number | null; loadingMore: boolean; moreError: string | null };

const KIND_TONE: Record<AuditKind, string> = {
  create: "badge-ok",
  update: "badge-info",
  delete: "badge-danger",
  status: "badge-warn",
  credential: "badge-danger",
  approve: "badge-ok",
};

function toForm(filters: AuditFilters): FormState {
  return {
    from: filters.from ?? "",
    to: filters.to ?? "",
    kind: filters.kind ?? "",
    entity: filters.entity ?? "",
    actorId: filters.actorId ?? "",
    recordId: filters.recordId ?? "",
  };
}

function hasFilters(form: FormState): boolean {
  return Object.values(form).some((value) => value.trim().length > 0);
}

function queryFor(values: FormState, beforeId: number | null = null): string {
  return auditQuery({
    from: values.from || null,
    to: values.to || null,
    kind: (values.kind || null) as AuditKind | null,
    entity: values.entity || null,
    actorId: values.actorId || null,
    recordId: values.recordId.trim() || null,
    beforeId,
  });
}

function actorLabel(entry: AuditEntry): { name: string; role: string | null } {
  const role = isPanelRole(entry.actorRole) ? PANEL_ROLE_LABEL[entry.actorRole] : null;
  if (entry.actorEmail) return { name: entry.actorEmail, role };
  if (entry.actorId) return { name: role ? `Membro (${role})` : "Ex-membro", role: null };
  return { name: "Sistema", role: null };
}

async function fetchPage(query: string): Promise<{ entries: AuditEntry[]; nextBeforeId: number | null }> {
  const response = await fetch(`/api/admin/audit${query ? `?${query}` : ""}`, { cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : `Não foi possível carregar a auditoria (erro ${response.status}).`);
  }
  return {
    entries: Array.isArray(data.entries) ? (data.entries as AuditEntry[]) : [],
    nextBeforeId: typeof data.nextBeforeId === "number" ? data.nextBeforeId : null,
  };
}

export function AuditLog({ initialFilters, members, scope }: Props) {
  const formId = useId();
  const [form, setForm] = useState<FormState>(() => toForm(initialFilters));
  const [applied, setApplied] = useState<FormState>(() => toForm(initialFilters));
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [openId, setOpenId] = useState<number | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async (values: FormState) => {
    const request = ++requestRef.current;
    setState({ status: "loading" });
    setOpenId(null);
    try {
      const page = await fetchPage(queryFor(values));
      if (request !== requestRef.current) return;
      setState({ status: "ready", entries: page.entries, nextBeforeId: page.nextBeforeId, loadingMore: false, moreError: null });
    } catch (error) {
      if (request !== requestRef.current) return;
      setState({ status: "error", message: error instanceof Error ? error.message : "Sem conexão com o servidor." });
    }
  }, []);

  useEffect(() => {
    void load(applied);
  }, [applied, load]);

  function apply(values: FormState) {
    const check = parseAuditFilters(new URLSearchParams(queryFor(values)));
    if (!check.ok) {
      setFieldError({ field: check.field, message: check.message });
      return;
    }
    setFieldError(null);
    const query = queryFor(values);
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    setApplied({ ...values, recordId: values.recordId.trim() });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    apply(form);
  }

  function clear() {
    const empty = toForm({ from: null, to: null, kind: null, entity: null, actorId: null, recordId: null, beforeId: null });
    setForm(empty);
    apply(empty);
  }

  async function loadMore() {
    if (state.status !== "ready" || state.loadingMore || state.nextBeforeId === null) return;
    const request = requestRef.current;
    setState({ ...state, loadingMore: true, moreError: null });
    try {
      const page = await fetchPage(queryFor(applied, state.nextBeforeId));
      if (request !== requestRef.current) return;
      setState((current) =>
        current.status === "ready"
          ? { status: "ready", entries: [...current.entries, ...page.entries], nextBeforeId: page.nextBeforeId, loadingMore: false, moreError: null }
          : current,
      );
    } catch (error) {
      if (request !== requestRef.current) return;
      setState((current) =>
        current.status === "ready"
          ? { ...current, loadingMore: false, moreError: error instanceof Error ? error.message : "Sem conexão com o servidor." }
          : current,
      );
    }
  }

  const errorFor = (field: keyof AuditFilters) => (fieldError?.field === field ? fieldError.message : null);
  const toError = errorFor("to");
  const fromError = errorFor("from");
  const recordError = errorFor("recordId");
  const filtered = hasFilters(applied);
  const busy = state.status === "loading";

  return (
    <div className="audit">
      <form className="audit-filters" onSubmit={submit} noValidate aria-label="Filtros da auditoria">
        <label className="field">
          <span>De</span>
          <input
            type="date"
            name="from"
            value={form.from}
            onChange={(event) => setForm({ ...form, from: event.target.value })}
            aria-invalid={fromError ? true : undefined}
            aria-describedby={`${formId}-from`}
          />
          <small id={`${formId}-from`} className={fromError ? "field-error" : undefined}>{fromError ?? "Fuso de Brasília"}</small>
        </label>
        <label className="field">
          <span>Até</span>
          <input
            type="date"
            name="to"
            value={form.to}
            onChange={(event) => setForm({ ...form, to: event.target.value })}
            aria-invalid={toError ? true : undefined}
            aria-describedby={`${formId}-to`}
          />
          <small id={`${formId}-to`} className={toError ? "field-error" : undefined}>{toError ?? "Inclui o dia todo"}</small>
        </label>
        <label className="field">
          <span>Ação</span>
          <select name="kind" value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
            <option value="">Todas</option>
            {AUDIT_KINDS.map((kind) => (
              <option key={kind} value={kind}>{AUDIT_KIND_LABEL[kind]}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Entidade</span>
          <select name="entity" value={form.entity} onChange={(event) => setForm({ ...form, entity: event.target.value })}>
            <option value="">Todas</option>
            {AUDIT_ENTITY_FILTERS.map((entity) => (
              <option key={entity} value={entity}>{AUDIT_ENTITY_LABEL[entity] ?? entity}</option>
            ))}
          </select>
        </label>
        {members ? (
          <label className="field">
            <span>Quem</span>
            <select name="actor" value={form.actorId} onChange={(event) => setForm({ ...form, actorId: event.target.value })}>
              <option value="">Todos</option>
              {members.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.email ?? member.userId.slice(0, 8)}
                  {isPanelRole(member.role) ? ` · ${PANEL_ROLE_LABEL[member.role]}` : ""}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="field">
          <span>ID do registro</span>
          <input
            name="record"
            value={form.recordId}
            autoComplete="off"
            spellCheck={false}
            placeholder="ex.: id do pedido"
            onChange={(event) => setForm({ ...form, recordId: event.target.value })}
            aria-invalid={recordError ? true : undefined}
            aria-describedby={`${formId}-record`}
          />
          <small id={`${formId}-record`} className={recordError ? "field-error" : undefined}>{recordError ?? "Busca exata"}</small>
        </label>
        <div className="audit-filter-actions">
          <button type="submit" className="button button-primary" disabled={busy} aria-busy={busy}>
            {busy ? "Buscando…" : "Aplicar filtros"}
          </button>
          <button type="button" className="button button-ghost" onClick={clear} disabled={busy || (!hasFilters(form) && !filtered)}>
            Limpar
          </button>
          {state.status === "ready" && state.entries.length > 0 ? (
            <button
              type="button"
              className="button button-secondary"
              disabled={busy}
              onClick={() => {
                const header = ["id", "quando", "ator", "papel", "acao", "entidade", "registro", "resumo"];
                const esc = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
                const lines = [
                  header.join(","),
                  ...state.entries.map((entry) => {
                    const actor = actorLabel(entry);
                    return [
                      entry.id,
                      entry.occurredAt,
                      actor.name,
                      actor.role ?? "",
                      entry.kind,
                      entry.entity,
                      entry.recordId ?? "",
                      entry.summary,
                    ]
                      .map(esc)
                      .join(",");
                  }),
                ];
                const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `auditoria-smkon-${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Exportar CSV
            </button>
          ) : null}
        </div>
      </form>

      {scope === "finance" ? (
        <p className="feedback feedback-info audit-scope">
          Seu papel (Financeiro) vê só a trilha financeira: pedidos da loja, vendas, ajustes, comissões e razão.
        </p>
      ) : null}

      {state.status === "loading" ? (
        <div className="skeleton-list audit-skeleton" aria-busy="true" aria-label="Carregando auditoria">
          {Array.from({ length: 6 }, (_, index) => <span key={index} />)}
        </div>
      ) : state.status === "error" ? (
        <div className="audit-error feedback feedback-error" role="alert">
          <span>{state.message}</span>
          <button type="button" className="button button-secondary" onClick={() => void load(applied)}>
            Tentar de novo
          </button>
        </div>
      ) : state.entries.length === 0 ? (
        <div className="empty">
          <p className="empty-title">{filtered ? "Nada com esses filtros" : "Nenhum registro ainda"}</p>
          <p>
            {filtered
              ? "Amplie o período ou remova algum filtro."
              : "Criações, edições, exclusões, mudanças de status e trocas de credencial aparecem aqui."}
          </p>
          {filtered ? (
            <button type="button" className="button button-secondary empty-action" onClick={clear}>
              Limpar filtros
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="audit-table-wrap">
            <table className="audit-table">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Quem</th>
                  <th scope="col">Ação</th>
                  <th scope="col">Entidade</th>
                  <th scope="col">O que mudou</th>
                </tr>
              </thead>
              <tbody>
                {state.entries.map((entry) => {
                  const actor = actorLabel(entry);
                  const open = openId === entry.id;
                  const detailsId = `${formId}-detalhe-${entry.id}`;
                  return (
                    <tr key={entry.id} className={open ? "is-open" : undefined}>
                      <td data-label="Quando">
                        <div className="audit-cell audit-when">
                          <time dateTime={entry.occurredAt}>{formatAuditDate(entry.occurredAt)}</time>
                        </div>
                      </td>
                      <td data-label="Quem">
                        <div className="audit-cell audit-who">
                          <span className="audit-truncate" title={actor.name}>{actor.name}</span>
                          {actor.role ? <span className="row-meta">{actor.role}</span> : null}
                        </div>
                      </td>
                      <td data-label="Ação">
                        <div className="audit-cell">
                          <span className={`badge ${KIND_TONE[entry.kind]}`}>{entry.kindLabel}</span>
                        </div>
                      </td>
                      <td data-label="Entidade">
                        <div className="audit-cell audit-entity">
                          <span>{entry.entityLabel}</span>
                          {entry.recordId ? (
                            <code className="audit-truncate" title={entry.recordId}>{entry.recordId}</code>
                          ) : null}
                        </div>
                      </td>
                      <td data-label="O que mudou">
                        <div className="audit-cell audit-summary">
                          <span>{entry.summary}</span>
                          {entry.changes.length > 0 ? (
                            <>
                              <button
                                type="button"
                                className="link audit-toggle"
                                aria-expanded={open}
                                aria-controls={detailsId}
                                onClick={() => setOpenId(open ? null : entry.id)}
                              >
                                {open ? "Ocultar campos" : `Ver ${entry.changes.length} campo${entry.changes.length > 1 ? "s" : ""}`}
                              </button>
                              {open ? (
                                <dl id={detailsId} className="audit-changes">
                                  {entry.changes.map((change) => (
                                    <div key={change.field} className="audit-change">
                                      <dt><code>{change.field}</code></dt>
                                      <dd>
                                        <span className="audit-before">{formatAuditValue(change.before)}</span>
                                        <span aria-hidden="true"> → </span>
                                        <span className="sr-only"> para </span>
                                        <span className="audit-after">{formatAuditValue(change.after)}</span>
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="audit-more">
            {state.moreError ? (
              <p className="feedback feedback-error" role="alert">{state.moreError}</p>
            ) : null}
            {state.nextBeforeId !== null ? (
              <button
                type="button"
                className="button button-secondary"
                onClick={() => void loadMore()}
                disabled={state.loadingMore}
                aria-busy={state.loadingMore}
              >
                {state.loadingMore ? "Carregando…" : state.moreError ? "Tentar carregar mais" : "Carregar mais"}
              </button>
            ) : (
              <p className="row-meta">
                {state.entries.length.toLocaleString("pt-BR")} registro{state.entries.length > 1 ? "s" : ""} · fim da trilha
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
