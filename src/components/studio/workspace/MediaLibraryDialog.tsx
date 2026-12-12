"use client";

/**
 * Imagens da biblioteca do workspace para inserir como camada (M2.3).
 *
 * Só mídia da biblioteca entra no documento (o id fica no documento; a licença é rastreada).
 * A miniatura usa a URL assinada da listagem (10 min); ao escolher, o editor baixa a imagem
 * inteira pelo cache de bitmaps e cria a camada na proporção original.
 *
 * Teclado: o campo de busca recebe o foco; Tab/Shift+Tab percorrem a grade; Setas movem
 * entre as miniaturas; Enter/Espaço inserem; Esc fecha.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { LICENSE_STATUS_LABEL, LICENSE_STATUS_TONE } from "@/lib/media/types";
import type { LibraryImage, MediaApi } from "@/lib/studio/media/types";

export type PickedLibraryImage = LibraryImage & { listedAt: number };

type Props = {
  api: MediaApi;
  /** Id que está sendo baixado depois da escolha (mostra o andamento na miniatura). */
  busyId: string | null;
  onPick: (image: PickedLibraryImage) => void;
  onClose: () => void;
};

const TONE_CLASS = { ok: "ok", warn: "alerta", danger: "erro", neutral: "neutro" } as const;

export function MediaLibraryDialog({ api, busyId, onPick, onClose }: Props) {
  const [items, setItems] = useState<PickedLibraryImage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  // Pedido de página (from = cursor; tick distingue pedidos iguais) e o último que terminou.
  const [want, setWant] = useState<{ from: string | null; tick: number }>({ from: null, tick: 0 });
  const [done, setDone] = useState<{ tick: number; error: string }>({ tick: -1, error: "" });
  const [query, setQuery] = useState("");
  const queryRef = useRef("");
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const loading = done.tick !== want.tick;
  const error = loading ? "" : done.error;

  const request = useCallback((from: string | null) => setWant((prev) => ({ from, tick: prev.tick + 1 })), []);

  useEffect(() => {
    let alive = true;
    api
      .list(want.from)
      .then((result) => {
        if (!alive) return;
        if (!result.ok) {
          setDone({ tick: want.tick, error: result.message });
          return;
        }
        const listedAt = Date.now();
        setItems((prev) => [...(want.from ? prev : []), ...result.items.map((item) => ({ ...item, listedAt }))]);
        setCursor(result.nextCursor);
        setDone({ tick: want.tick, error: "" });
        // Busca vale para a biblioteca inteira: com texto digitado, as próximas páginas vêm sozinhas.
        if (queryRef.current.trim() && result.nextCursor) setWant((prev) => (prev.tick === want.tick ? { from: result.nextCursor, tick: prev.tick + 1 } : prev));
      })
      .catch((reason: unknown) => alive && setDone({ tick: want.tick, error: reason instanceof Error ? reason.message : "Não foi possível carregar a biblioteca." }));
    return () => {
      alive = false;
    };
  }, [api, want]);

  const dialogRef = useRef<HTMLDivElement>(null);
  // Foco: entra na busca; ao fechar, volta para quem abriu (botão da barra, paleta…).
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    searchRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  /** aria-modal: Tab e Shift+Tab circulam só dentro do diálogo. */
  const trapTab = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusables = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), input, a[href]")].filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const search = (text: string) => {
    queryRef.current = text;
    setQuery(text);
    if (text.trim() && cursor && !loading && !error) request(cursor);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;
  }, [items, query]);

  const moveFocus = (from: HTMLElement, delta: number | "row-up" | "row-down") => {
    const buttons = [...(gridRef.current?.querySelectorAll<HTMLButtonElement>("button.ws-media-item") ?? [])];
    const index = buttons.indexOf(from as HTMLButtonElement);
    if (index < 0) return;
    let step = typeof delta === "number" ? delta : 0;
    if (typeof delta === "string") {
      const top = buttons[index].offsetTop;
      const perRow = Math.max(1, buttons.filter((button) => button.offsetTop === top).length);
      step = delta === "row-up" ? -perRow : perRow;
    }
    buttons[Math.max(0, Math.min(buttons.length - 1, index + step))]?.focus();
  };

  return (
    <div className="ws-modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="ws-dialog ws-media"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ws-media-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
            return;
          }
          trapTab(event);
        }}
      >
        <header className="ws-dialog-head">
          <h2 id="ws-media-title">Inserir imagem da biblioteca</h2>
          <button type="button" className="ws-btn" onClick={onClose}>
            Fechar
          </button>
        </header>
        <div className="ws-media-search">
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => search(event.target.value)}
            placeholder="Buscar pelo nome do arquivo"
            aria-label="Buscar imagem pelo nome"
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                gridRef.current?.querySelector<HTMLButtonElement>("button.ws-media-item")?.focus();
              }
            }}
          />
          <span className="ws-media-count" aria-live="polite">
            {loading && (!items.length || query.trim()) ? (query.trim() ? "Buscando em toda a biblioteca…" : "Carregando…") : `${shown.length} ${shown.length === 1 ? "imagem" : "imagens"}${cursor ? "+" : ""}`}
          </span>
        </div>
        <div className="ws-media-body">
          {error ? (
            <p className="feedback feedback-error" role="alert">
              {error}{" "}
              <button type="button" className="ws-btn ws-btn-ghost" onClick={() => request(items.length ? cursor : null)}>
                Tentar de novo
              </button>
            </p>
          ) : null}
          {!loading && !error && items.length === 0 && !cursor ? (
            <p className="ws-empty">
              Nenhuma imagem na biblioteca deste workspace. Envie em <Link href="/midia">Mídia</Link> e registre a licença; ela aparece aqui.
            </p>
          ) : null}
          {items.length > 0 && shown.length === 0 && !loading ? <p className="ws-empty">Nenhuma imagem com “{query}” no nome.</p> : null}
          <ul ref={gridRef} className="ws-media-grid">
            {shown.map((item) => {
              const tone = TONE_CLASS[LICENSE_STATUS_TONE[item.licenseStatus]];
              const busy = busyId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`ws-media-item${busy ? " busy" : ""}`}
                    // aria-disabled (não disabled): o foco do teclado fica na miniatura enquanto baixa.
                    aria-disabled={!!busyId || undefined}
                    aria-busy={busy || undefined}
                    aria-label={`Inserir ${item.name} (${LICENSE_STATUS_LABEL[item.licenseStatus]})`}
                    onClick={() => {
                      if (!busyId) onPick(item);
                    }}
                    onKeyDown={(event) => {
                      const moves: Record<string, number | "row-up" | "row-down"> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: "row-up", ArrowDown: "row-down" };
                      const move = moves[event.key];
                      if (move === undefined) return;
                      event.preventDefault();
                      if (move === "row-up" && event.currentTarget === gridRef.current?.querySelector("button.ws-media-item")) searchRef.current?.focus();
                      else moveFocus(event.currentTarget, move);
                    }}
                  >
                    <span className="ws-media-thumb">
                      {item.url ? (
                        // URL assinada do Supabase Storage (img-src da CSP permite a origem; COEP credentialless carrega sem CORP).
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.url} alt="" loading="lazy" decoding="async" />
                      ) : (
                        <span className="ws-media-nothumb">sem prévia</span>
                      )}
                      {busy ? <span className="ws-media-progress">Baixando…</span> : null}
                    </span>
                    <span className="ws-media-name" title={item.name}>
                      {item.name}
                    </span>
                    <span className={`ws-badge ws-badge-${tone}`}>{LICENSE_STATUS_LABEL[item.licenseStatus]}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {cursor && !error ? (
            <button type="button" className="ws-btn ws-media-more" disabled={loading} onClick={() => request(cursor)}>
              {loading ? "Carregando…" : "Carregar mais"}
            </button>
          ) : null}
        </div>
        <p className="ws-dialog-note ws-media-foot">
          A imagem entra na proporção original, centralizada na área visível. Sem licença comercial válida ela entra, mas registre a licença em Mídia antes de publicar a peça.
        </p>
      </div>
    </div>
  );
}
