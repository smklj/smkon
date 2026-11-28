"use client";

import { useMemo, useState } from "react";
import { ASSIST_ACTIONS, proposeAdjustment, type AssistInput, type AssistProposal } from "@/lib/scene/assist";
import type { BindingData, LatestEvidence } from "@/lib/scene/bindings";
import { SCENE_FORMATS, sceneFormatOf, type Box, type SceneFormat } from "@/lib/scene/geometry";
import { renderPageSvg } from "@/lib/scene/render";
import type { SceneDocument } from "@/lib/scene/types";

type Props = {
  doc: SceneDocument;
  pageIndex: number;
  canBrand: boolean;
  hasBindings: boolean;
  /** Caixas das camadas da página aberta, medidas no SVG desenhado. */
  measureBoxes: () => Record<string, Box>;
  /** Dados dos produtos ligados (mesma rota do botão “Atualizar dados do produto”). */
  loadProductData: () => Promise<{ data: BindingData; latest: LatestEvidence }>;
  resolveAsset: (assetId: string) => string | undefined;
  /** Aplica a proposta como um passo de desfazer (só o rascunho muda). */
  onApply: (doc: SceneDocument, summary: string) => void;
};

/**
 * Ajustes automáticos (F5): a pessoa escolhe uma ação, vê o que mudaria e as
 * checagens, e decide. Nada é aplicado sem o clique em “Aplicar”; aplicar só muda
 * o rascunho, que precisa ser salvo e aprovado antes de publicar.
 */
export function AssistPanel({ doc, pageIndex, canBrand, hasBindings, measureBoxes, loadProductData, resolveAsset, onApply }: Props) {
  const current = sceneFormatOf(doc);
  const [format, setFormat] = useState<SceneFormat>(current === "9:16" ? "1:1" : "9:16");
  const [state, setState] = useState<{ base: SceneDocument; proposal: AssistProposal } | null>(null);
  const proposal = state?.proposal ?? null;
  const setProposal = (next: AssistProposal | null, base: SceneDocument = doc) => setState(next ? { base, proposal: next } : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Carrega os dados dos produtos ligados (uma vez por ação), monta a entrada e roda Planner → Executor → Verifier. */
  async function run(build: (loaded: { data: BindingData; latest: LatestEvidence } | null) => AssistInput) {
    setError(null);
    setLoading(true);
    try {
      const loaded = hasBindings ? await loadProductData() : null;
      const input = build(loaded);
      setProposal(proposeAdjustment(doc, input, { allowBrand: canBrand, bindingData: loaded?.data }));
    } catch (err) {
      setProposal(null);
      setError(err instanceof Error ? err.message : "Não foi possível montar o ajuste.");
    } finally {
      setLoading(false);
    }
  }

  const preview = useMemo(() => {
    if (!proposal || proposal.changes.length === 0) return null;
    const index = Math.min(pageIndex, proposal.doc.pages.length - 1);
    try {
      return { svg: renderPageSvg(proposal.doc, { pageIndex: index, idPrefix: "as", resolveAsset }), ratio: `${proposal.doc.width} / ${proposal.doc.height}` };
    } catch {
      return null;
    }
  }, [proposal, pageIndex, resolveAsset]);

  // A peça mudou depois da proposta (edição à mão, desfazer): a proposta deixa de valer.
  const stale = state !== null && state.base !== doc;

  const errors = proposal?.checks.filter((check) => check.severity === "error") ?? [];
  const warnings = proposal?.checks.filter((check) => check.severity === "warning") ?? [];

  return (
    <section className="scene-panel scene-assist" aria-label="Ajustes automáticos" data-testid="scene-assist">
      <h3 className="scene-panel-title">Ajustes automáticos</h3>
      <p className="scene-assist-hint">Regras da marca, sem IA paga. Você vê o que muda antes de aplicar.</p>

      <div className="scene-assist-actions">
        <div className="scene-assist-row">
          <label className="scene-field">
            <span className="sr-only">Proporção do ajuste</span>
            <select value={format} onChange={(event) => setFormat(event.target.value as SceneFormat)}>
              {Object.keys(SCENE_FORMATS).map((value) => (
                <option key={value} value={value} disabled={value === current}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn-canvas-action"
            disabled={loading}
            title={ASSIST_ACTIONS.reformat.description}
            onClick={() => run(() => ({ action: "reformat", format }))}
          >
            {ASSIST_ACTIONS.reformat.title}
          </button>
        </div>
        <button
          type="button"
          className="btn-canvas-action"
          disabled={loading || !hasBindings}
          title={hasBindings ? ASSIST_ACTIONS["refresh-product"].description : "Nenhum texto desta peça está ligado a um produto."}
          onClick={() =>
            run((loaded) => {
              if (!loaded) throw new Error("Nenhum texto desta peça está ligado a um produto.");
              return { action: "refresh-product", data: loaded.data, latest: loaded.latest };
            })
          }
        >
          {ASSIST_ACTIONS["refresh-product"].title}
        </button>
        <button
          type="button"
          className="btn-canvas-action"
          disabled={loading}
          title={`${ASSIST_ACTIONS["safe-area"].description} Vale para a página aberta.`}
          onClick={() => run(() => ({ action: "safe-area", boxes: measureBoxes() }))}
        >
          {ASSIST_ACTIONS["safe-area"].title}
        </button>
      </div>

      {loading && <p className="scene-assist-hint" role="status">Montando a proposta…</p>}
      {error && (
        <p className="scene-save-error" role="alert">
          {error}
        </p>
      )}

      {proposal && (
        <div className="scene-assist-proposal" data-testid="scene-assist-proposal" aria-live="polite">
          <p className="scene-assist-title">{proposal.title}</p>
          {proposal.notes.map((note) => (
            <p key={note} className="scene-assist-note">
              {note}
            </p>
          ))}

          {proposal.changes.length > 0 && (
            <>
              <p className="scene-assist-sub">O que muda ({proposal.changes.length})</p>
              <ul className="scene-assist-changes">
                {proposal.changes.map((change, index) => (
                  <li key={`${change.kind}-${change.pageId ?? ""}-${change.layerId ?? ""}-${index}`}>{change.label}</li>
                ))}
              </ul>
            </>
          )}

          {preview && (
            <div className="scene-assist-preview" aria-label="Prévia depois do ajuste" role="img">
              <div style={{ aspectRatio: preview.ratio }} dangerouslySetInnerHTML={{ __html: preview.svg }} />
            </div>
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
                onApply(proposal.doc, `${proposal.title}: ${proposal.changes.length} mudança(s) aplicada(s) no rascunho. Salve para criar a versão nova.`);
                setProposal(null);
              }}
            >
              Aplicar
            </button>
            <button type="button" className="btn-canvas-action" onClick={() => setProposal(null)}>
              Descartar
            </button>
          </div>
          {stale && <p className="scene-assist-note">A peça mudou depois desta proposta: monte de novo.</p>}
        </div>
      )}
    </section>
  );
}
