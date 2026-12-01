"use client";

import { useCallback, useEffect, useState } from "react";
import type { RenderView } from "@/lib/factory/render-service";
import type { ScenePiece } from "../SceneSaveControl";

type Props = {
  piece: ScenePiece | null;
  /** Há alterações não salvas: o render é sempre da versão salva. */
  dirty: boolean;
  canWrite: boolean;
};

const STATUS_LABEL: Record<RenderView["status"], string> = {
  queued: "Na fila",
  rendering: "Renderizando",
  done: "Pronto",
  failed: "Falhou",
  canceled: "Cancelado",
};

const POLL_MS = 15_000;

function describe(render: RenderView): string {
  if (render.status === "done") {
    const size = render.sizeBytes ? `${(render.sizeBytes / 1048576).toFixed(1)} MB` : "";
    const codecs = `${render.videoCodec === "avc" ? "H.264" : (render.videoCodec ?? "").toUpperCase()}${render.audioCodec ? ` + ${render.audioCodec === "aac" ? "AAC" : render.audioCodec.toUpperCase()}` : ", sem áudio"}`;
    const seconds = render.durationSeconds ? `${render.durationSeconds.toFixed(1).replace(".", ",")} s` : "";
    return [seconds, codecs, size].filter(Boolean).join(" · ");
  }
  if (render.status === "failed") return render.errorDetail ?? render.errorCode ?? "Erro desconhecido.";
  if (render.status === "queued") {
    return render.errorCode ? `Nova tentativa (${render.attempts}/3) depois de: ${render.errorDetail ?? render.errorCode}` : "O worker pega a fila a cada 30 min.";
  }
  if (render.status === "rendering") return `Tentativa ${render.attempts}/3.`;
  return "";
}

/**
 * Render sem pessoa (Fábrica R6): pede o MP4 da versão SALVA ao worker do GitHub Actions, que usa
 * o mesmo motor do botão "Exportar MP4" e guarda o arquivo no Storage do workspace. Publicar
 * continua exigindo a aprovação da versão exata.
 */
export function ServerRenderPanel({ piece, dirty, canWrite }: Props) {
  const [renders, setRenders] = useState<RenderView[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pieceId = piece?.id ?? null;

  const load = useCallback(async () => {
    if (!pieceId) return;
    const res = await fetch(`/api/factory/render?contentItemId=${encodeURIComponent(pieceId)}`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (res.status === 503) {
      setUnavailable(true);
      return;
    }
    if (!res.ok) throw new Error(body.error || "Não foi possível carregar os renders.");
    setUnavailable(false);
    setRenders(body.renders as RenderView[]);
  }, [pieceId]);

  useEffect(() => {
    // Busca inicial da lista ao abrir a peça; erro de rede aparece no painel.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Não foi possível carregar os renders."));
  }, [load]);

  const active = renders.some((render) => render.status === "queued" || render.status === "rendering");
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void load().catch(() => undefined), POLL_MS);
    return () => clearInterval(timer);
  }, [active, load]);

  if (!piece) return null;
  const current = renders.find((render) => render.contentHash === piece.contentHash && render.status !== "failed" && render.status !== "canceled");
  const blocked = !canWrite ? "Só owner ou admin pede render." : dirty ? "Salve o vídeo: o render é sempre da versão salva." : null;

  async function request() {
    if (!piece) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/factory/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentItemId: piece.id, contentHash: piece.contentHash }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 503) setUnavailable(true);
      if (!res.ok) throw new Error(body.error || "Não foi possível pedir o render.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível pedir o render.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/factory/render?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Não foi possível cancelar.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível cancelar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="server-render" aria-label="Render no servidor">
      <div className="server-render-head">
        <div>
          <h3>Render no servidor</h3>
          <p className="scene-save-hint">MP4 da versão salva, gerado sem ninguém com o editor aberto (H.264 + AAC, até 50 MB). Não publica nada.</p>
        </div>
        <button
          type="button"
          className="btn-canvas-action"
          onClick={request}
          disabled={busy || unavailable || Boolean(blocked) || Boolean(current)}
          title={blocked ?? (current ? "Esta versão já tem render." : undefined)}
        >
          {current ? (current.status === "done" ? "Versão já renderizada" : "Render pedido") : busy ? "Pedindo…" : "Renderizar no servidor"}
        </button>
      </div>
      {unavailable && <p className="scene-save-hint" role="note">O render no servidor ainda não está ativo neste ambiente.</p>}
      {blocked && !unavailable && <p className="scene-save-hint">{blocked}</p>}
      {error && <p className="scene-save-error" role="alert">{error}</p>}
      {renders.length > 0 && (
        <ul className="server-render-list" aria-live="polite">
          {renders.map((render) => (
            <li key={render.id} data-status={render.status}>
              <span className="server-render-status">{STATUS_LABEL[render.status]}</span>
              <span>
                Versão {render.version}
                {render.contentHash === piece.contentHash ? " (atual)" : ""} · {describe(render)}
              </span>
              {render.status === "done" && render.downloadUrl && (
                <a className="btn-canvas-action" href={render.downloadUrl} rel="noopener">Baixar MP4</a>
              )}
              {render.status === "queued" && canWrite && (
                <button type="button" className="btn-canvas-action" onClick={() => cancel(render.id)} disabled={busy}>Cancelar</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
