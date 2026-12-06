"use client";

/**
 * Peças de interface da nuvem do editor (M2.2): indicador na barra e painel de conflito.
 * O painel de conflito fica sobre a área de trabalho sem cobrir o documento: o usuário
 * alterna entre "Minha" e "Da nuvem" no próprio canvas antes de escolher.
 */
import { useEffect, useRef } from "react";
import { cloudLabel } from "@/lib/studio/cloud/status";
import type { SyncStatus } from "@/lib/studio/cloud/sync";
import type { CloudProject } from "@/lib/studio/cloud/types";
import { formatVersionTime } from "@/lib/studio/workspace/versions";

export function CloudChip({ status, onRetry, onResolve }: { status: SyncStatus | null; onRetry: () => void; onResolve: () => void }) {
  const label = cloudLabel(status);
  const actionable = status?.state === "parado" || status?.state === "conflito";
  const content = (
    <>
      <span className="ws-cloud-dot" aria-hidden="true" />
      <span className="ws-cloud-text">{label.text}</span>
    </>
  );
  if (!actionable) {
    return (
      <span className={`ws-cloud ws-cloud-${label.tone}`} role="status" title={label.detail} data-state={status?.state ?? "verificando"}>
        {content}
        <span className="sr-only">. {label.detail}</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`ws-cloud ws-cloud-${label.tone} ws-cloud-action`}
      title={label.detail}
      data-state={status?.state}
      onClick={status?.state === "conflito" ? onResolve : onRetry}
      aria-label={`${label.text}. ${label.detail} ${status?.state === "conflito" ? "Abrir a escolha." : "Tentar de novo."}`}
    >
      {content}
      <span className="ws-cloud-cta">{status?.state === "conflito" ? "Resolver" : "Tentar de novo"}</span>
    </button>
  );
}

type ConflictProps = {
  remote: CloudProject;
  mineName: string;
  showing: "minha" | "nuvem";
  busy: boolean;
  error: string;
  onShow: (which: "minha" | "nuvem") => void;
  onKeepMine: () => void;
  onUseCloud: () => void;
  onKeepBoth: () => void;
};

export function ConflictPanel({ remote, mineName, showing, busy, error, onShow, onKeepMine, onUseCloud, onKeepBoth }: ConflictProps) {
  const firstRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  const remoteWhen = formatVersionTime(Date.parse(remote.updatedAt));
  return (
    <>
      {/* Bloqueia a edição enquanto compara, sem esconder o documento. */}
      <div className="ws-conflict-shield" aria-hidden="true" />
      <section className="ws-conflict" role="dialog" aria-modal="true" aria-labelledby="ws-conflict-title" aria-describedby="ws-conflict-desc" onKeyDown={(event) => event.stopPropagation()}>
        <h2 id="ws-conflict-title">Este projeto mudou na nuvem</h2>
        <p id="ws-conflict-desc">
          {remote.updatedByMe ? "Você salvou" : "Outro membro salvou"} a versão {remote.version} {remoteWhen} (em outra aba ou dispositivo) enquanto você editava aqui. Compare no canvas e escolha. A versão que sair fica guardada no histórico de versões.
        </p>
        <div className="ws-conflict-compare" role="radiogroup" aria-label="Mostrar no canvas">
          <button ref={firstRef} type="button" role="radio" aria-checked={showing === "minha"} onClick={() => onShow("minha")}>
            <strong>Minha</strong>
            <span>“{mineName}” · neste navegador</span>
          </button>
          <button type="button" role="radio" aria-checked={showing === "nuvem"} onClick={() => onShow("nuvem")}>
            <strong>Da nuvem</strong>
            <span>
              “{remote.name}” · v{remote.version} · {remoteWhen}
            </span>
          </button>
        </div>
        {error ? (
          <p className="feedback feedback-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="ws-conflict-actions">
          <button type="button" className="ws-btn ws-btn-primary" disabled={busy} onClick={onKeepMine}>
            Manter a minha
          </button>
          <button type="button" className="ws-btn" disabled={busy} onClick={onUseCloud}>
            Usar a da nuvem
          </button>
          <button type="button" className="ws-btn ws-btn-ghost" disabled={busy} onClick={onKeepBoth}>
            Manter as duas
          </button>
        </div>
        <p className="ws-conflict-note">“Manter as duas” salva a sua como projeto novo e abre a da nuvem neste.</p>
      </section>
    </>
  );
}
