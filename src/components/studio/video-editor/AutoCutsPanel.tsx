"use client";

import { useEffect, useRef, useState } from "react";
import type { AutoCutsOptions, CutReason } from "@/lib/factory/cuts";
import { ASSIST_ACTIONS, proposeAdjustment, type AssistProposal } from "@/lib/scene/assist";
import type { SceneDocument } from "@/lib/scene/types";
import { analyzeTimeline, type AutoCutsProgress } from "./auto-cuts";

type Props = {
  doc: SceneDocument;
  canBrand: boolean;
  /** Leva o cursor da prévia a um instante da versão atual (ouvir o trecho antes de aplicar). */
  onSeek: (t: number) => void;
  /** Aplica a proposta como um passo de desfazer (só o rascunho muda). */
  onApply: (doc: SceneDocument, summary: string) => void;
};

const REASON_LABEL: Record<CutReason, string> = { silence: "Silêncio", breath: "Respiro", retake: "Retake" };

const fmt = (t: number) => `${t.toFixed(1).replace(".", ",")} s`;

/**
 * Cortes automáticos (Fábrica R4) como proposta da F5: mede o vídeo montado no navegador,
 * aplica as regras (silêncio, respiro, retake, mudança de cena), mostra cada trecho e o
 * que muda, e só aplica com o clique da pessoa.
 */
export function AutoCutsPanel({ doc, canBrand, onSeek, onApply }: Props) {
  const [options, setOptions] = useState<AutoCutsOptions>({ silences: true, retakes: true, scenes: true });
  const [progress, setProgress] = useState<AutoCutsProgress | null>(null);
  const [state, setState] = useState<{ base: SceneDocument; proposal: AssistProposal } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const running = useRef(false);
  const proposal = state?.proposal ?? null;
  // A peça mudou depois da proposta (edição à mão, desfazer): a proposta deixa de valer.
  const stale = state !== null && state.base !== doc;

  // Fechar o editor no meio da análise para o download e a decodificação.
  useEffect(() => () => abort.current?.abort(), []);

  async function propose() {
    if (running.current) return;
    if (!options.silences && !options.retakes && !options.scenes) return setError("Escolha ao menos uma regra.");
    running.current = true;
    const base = doc;
    const controller = new AbortController();
    abort.current = controller;
    setError(null);
    setState(null);
    setProgress({ stage: "áudio", ratio: 0 });
    try {
      const analysis = await analyzeTimeline(base, options, setProgress, controller.signal);
      setState({ base, proposal: proposeAdjustment(base, { action: "auto-cuts", analysis }, { allowBrand: canBrand }) });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") setError("Análise cancelada.");
      else setError(err instanceof Error ? `Cortes automáticos: ${err.message}` : "Não foi possível analisar o vídeo.");
    } finally {
      running.current = false;
      abort.current = null;
      setProgress(null);
    }
  }

  const errors = proposal?.checks.filter((check) => check.severity === "error") ?? [];
  const warnings = proposal?.checks.filter((check) => check.severity === "warning") ?? [];
  const segments = proposal?.segments;
  // Trocar as regras descarta a proposta montada com as regras antigas.
  const toggle = (key: keyof AutoCutsOptions) => (event: { target: { checked: boolean } }) => {
    setOptions((current) => ({ ...current, [key]: event.target.checked }));
    setState(null);
  };

  return (
    <section className="scene-panel scene-assist" aria-label="Cortes automáticos" data-testid="auto-cuts">
      <h3 className="scene-panel-title">{ASSIST_ACTIONS["auto-cuts"].title}</h3>
      <p className="scene-assist-hint">
        Regras sobre o vídeo montado, medidas no seu navegador. Você ouve cada trecho e vê o que muda antes de aplicar; a legenda acompanha o tempo
        novo.
      </p>
      <div className="scene-assist-actions">
        <label className="scene-check">
          <input type="checkbox" checked={options.silences} disabled={progress !== null} onChange={toggle("silences")} />
          <span>Silêncios e respiros longos</span>
        </label>
        <label className="scene-check">
          <input type="checkbox" checked={options.retakes} disabled={progress !== null} onChange={toggle("retakes")} />
          <span>Retakes (frases repetidas na legenda automática)</span>
        </label>
        <label className="scene-check">
          <input type="checkbox" checked={options.scenes} disabled={progress !== null} onChange={toggle("scenes")} />
          <span>Dividir clipes nas mudanças de cena</span>
        </label>
        <div className="scene-assist-row">
          <button type="button" className="btn-canvas-action primary" onClick={propose} disabled={progress !== null || doc.video!.clips.length === 0}>
            {progress ? "Analisando…" : "Propor cortes"}
          </button>
          {progress && (
            <button type="button" className="btn-canvas-action" onClick={() => abort.current?.abort()}>
              Cancelar
            </button>
          )}
        </div>
      </div>

      {progress && (
        <p className="scene-assist-hint" role="status" data-testid="auto-cuts-progress">
          {progress.stage === "áudio" ? "Lendo o áudio" : "Comparando os quadros"}… {Math.round(progress.ratio * 100)}%
        </p>
      )}
      {error && (
        <p className="scene-save-error" role="alert">
          {error}
        </p>
      )}

      <div aria-live="polite">
      {proposal && (
        <div className="scene-assist-proposal" data-testid="auto-cuts-proposal">
          <p className="scene-assist-title">{proposal.title}</p>
          {proposal.notes.map((note, index) => (
            <p key={`${index}-${note}`} className="scene-assist-note">
              {note}
            </p>
          ))}

          {segments && (segments.cuts.length > 0 || segments.splits.length > 0) && (
            <>
              <p className="scene-assist-sub">Trechos ({segments.cuts.length + segments.splits.length}) · clique para ouvir na versão atual</p>
              <ul className="scene-assist-changes auto-cuts-segments" aria-label="Trechos da proposta">
                {segments.cuts.map((cut, index) => (
                  <li key={`corte-${index}-${cut.start}`}>
                    <button type="button" className="auto-cuts-segment" onClick={() => !stale && onSeek(Math.max(0, cut.start - 0.5))} aria-disabled={stale}>
                      <span className={`auto-cuts-tag ${cut.reason}`}>{REASON_LABEL[cut.reason]}</span>
                      <span>
                        {fmt(cut.start)} a {fmt(cut.end)} sai
                      </span>
                    </button>
                    {cut.label && <span className="auto-cuts-detail">{cut.label}</span>}
                  </li>
                ))}
                {segments.splits.map((split, index) => (
                  <li key={`cena-${index}-${split.at}`}>
                    <button type="button" className="auto-cuts-segment" onClick={() => !stale && onSeek(Math.max(0, split.at - 0.5))} aria-disabled={stale}>
                      <span className="auto-cuts-tag scene">Cena</span>
                      <span>clipe dividido em {fmt(split.at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {proposal.changes.length > 0 && (
            <>
              <p className="scene-assist-sub">O que muda ({proposal.changes.length})</p>
              <ul className="scene-assist-changes">
                {proposal.changes.map((change, index) => (
                  <li key={`${change.kind}-${change.layerId ?? ""}-${index}`}>{change.label}</li>
                ))}
              </ul>
            </>
          )}

          {errors.length > 0 && (
            <ul className="scene-assist-checks error" aria-label="Impede aplicar">
              {errors.map((check) => (
                <li key={`${check.id}-${check.message}`}>{check.message}</li>
              ))}
            </ul>
          )}
          {warnings.length > 0 && (
            <ul className="scene-assist-checks warning" aria-label="Avisos">
              {warnings.map((check) => (
                <li key={`${check.id}-${check.message}`}>{check.message}</li>
              ))}
            </ul>
          )}

          <div className="scene-assist-row">
            <button
              type="button"
              className="btn-canvas-action primary"
              disabled={!proposal.applicable || stale}
              onClick={() => {
                const removed = proposal.segments?.removedSeconds ?? 0;
                onApply(
                  proposal.doc,
                  `Cortes automáticos aplicados no rascunho${removed > 0 ? ` (${fmt(removed)} a menos)` : ""}. Ctrl+Z desfaz; salve para criar a versão nova.`,
                );
                setState(null);
              }}
            >
              Aplicar cortes
            </button>
            <button type="button" className="btn-canvas-action" onClick={() => setState(null)}>
              Descartar
            </button>
          </div>
          {stale && <p className="scene-assist-note">O vídeo mudou depois desta proposta: proponha de novo.</p>}
        </div>
      )}
      </div>
    </section>
  );
}
