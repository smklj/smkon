"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { compressProductImage } from "@/lib/admin/image-compress";

const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB antes da compressão WebP no navegador
const MAX_COMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB limite da API
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

type PendingUpload = {
  tempId: string;
  previewUrl: string;
  fileName: string;
};

type Props = {
  /** Lista atual de URLs persistentes (nunca blob:). */
  urls: string[];
  /** Callback chamado sempre que a lista de URLs persistentes mudar. */
  onChange: (nextUrls: string[]) => void;
  /** Limite máximo de fotos no carrossel (padrão 12). */
  maxImages?: number;
  /** Desabilita ações enquanto o formulário pai estiver salvando. */
  disabled?: boolean;
  /** Habilita atalho global Ctrl+V enquanto este componente estiver montado e ativo. */
  enableGlobalPaste?: boolean;
  /** Exibe campo de texto avançado para colar/editar URLs https:// manualmente. */
  showManualUrls?: boolean;
  /** Callback opcional para avisar o formulário pai quando há upload em andamento. */
  onUploadingChange?: (uploading: boolean) => void;
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type?.toLowerCase() ?? "text";
    return !["button", "submit", "reset", "checkbox", "radio", "file"].includes(type);
  }
  return false;
}

function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith("image/")) return true;
  return IMAGE_EXT_RE.test(file.name || "");
}

function extractClipboardImageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files: File[] = [];
  if (data.items && data.items.length > 0) {
    for (let i = 0; i < data.items.length; i += 1) {
      const item = data.items[i];
      if (item.kind === "file" && item.type.toLowerCase().startsWith("image/")) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  if (files.length === 0 && data.files && data.files.length > 0) {
    for (let i = 0; i < data.files.length; i += 1) {
      const file = data.files[i];
      if (isLikelyImageFile(file)) files.push(file);
    }
  }
  return files;
}

/**
 * Uploader unificado de fotos de produto (Mobile + Desktop):
 * - Galeria / dispositivo (`accept="image/*" multiple`)
 * - Colar imagem direto da área de transferência (Ctrl+C / Ctrl+V)
 * - Arrastar e soltar (Drag & Drop)
 * - Carrossel com pré-visualização imediata, capa, reordenação e exclusão
 * - Persistência real no Storage (`/api/admin/store/products/upload`), sem nunca salvar `blob:`.
 */
export function ProductImageUploader({
  urls,
  onChange,
  maxImages = 12,
  disabled = false,
  enableGlobalPaste = true,
  showManualUrls = true,
  onUploadingChange,
}: Props) {
  const galleryInputId = useId();
  const coverInputId = useId();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualDraft, setManualDraft] = useState("");
  const dragCounterRef = useRef(0);
  const urlsRef = useRef(urls);
  const pendingRef = useRef(pending);

  useEffect(() => {
    urlsRef.current = urls;
  }, [urls]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  const uploading = pending.length > 0;

  useEffect(() => {
    onUploadingChange?.(uploading);
  }, [uploading, onUploadingChange]);

  // Garante revogação de qualquer blob: temporário ao desmontar.
  useEffect(() => {
    return () => {
      for (const item of pendingRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  const uploadFiles = useCallback(
    async (rawFiles: File[], options?: { asCover?: boolean; originLabel?: string }) => {
      if (disabled || rawFiles.length === 0) return;
      setFeedback(null);

      const imageFiles = rawFiles.filter(isLikelyImageFile);
      if (imageFiles.length === 0) {
        setFeedback({ type: "err", text: "Nenhum arquivo de imagem válido foi encontrado. Use JPG, PNG ou WebP." });
        return;
      }

      const oversized = imageFiles.find((f) => f.size > MAX_RAW_IMAGE_BYTES);
      if (oversized) {
        setFeedback({
          type: "err",
          text: `A imagem "${oversized.name || "colada"}" excede o limite de 15 MB.`,
        });
        return;
      }

      const currentCount = urlsRef.current.length + pendingRef.current.length;
      const remaining = options?.asCover ? Math.max(1, maxImages - currentCount) : Math.max(0, maxImages - currentCount);
      if (!options?.asCover && remaining <= 0) {
        setFeedback({ type: "err", text: `Limite máximo de ${maxImages} fotos por produto atingido.` });
        return;
      }

      const batch = options?.asCover ? imageFiles.slice(0, 1) : imageFiles.slice(0, remaining);
      const batchPending: PendingUpload[] = batch.map((file, idx) => ({
        tempId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        previewUrl: URL.createObjectURL(file),
        fileName: file.name || `imagem-colada-${idx + 1}.png`,
      }));

      setPending((prev) => [...prev, ...batchPending]);

      const uploadedUrls: string[] = [];
      const errors: string[] = [];

      for (let i = 0; i < batch.length; i += 1) {
        const rawFile = batch[i];
        const marker = batchPending[i];
        try {
          const compressed = await compressProductImage(rawFile);
          if (compressed.size <= 0 || compressed.size > MAX_COMPRESSED_BYTES) {
            errors.push(`"${marker.fileName}" ficou acima de 5 MB mesmo após otimização.`);
            continue;
          }

          const allowedMimes = new Set(["image/webp", "image/jpeg", "image/png"]);
          if (!allowedMimes.has((compressed.type || "").toLowerCase())) {
            errors.push(`Não foi possível converter "${marker.fileName}" para WebP/JPG/PNG.`);
            continue;
          }

          const body = new FormData();
          body.append("file", compressed);

          const res = await fetch("/api/admin/store/products/upload", {
            method: "POST",
            body,
          });
          const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
          if (!res.ok || !data.url || data.url.startsWith("blob:")) {
            errors.push(data.error || `Falha ao enviar "${marker.fileName}" (HTTP ${res.status}).`);
            continue;
          }
          uploadedUrls.push(data.url);
        } catch {
          const isHeic = /\.(heic|heif)$/i.test(rawFile.name || "") || /heic|heif/i.test(rawFile.type || "");
          errors.push(
            isHeic
              ? `"${marker.fileName}": formato HEIC/HEIF não é suportado por este navegador. Exporte ou salve a foto como JPG ou PNG.`
              : `Erro ao processar ou enviar "${marker.fileName}".`,
          );
        } finally {
          URL.revokeObjectURL(marker.previewUrl);
          setPending((prev) => prev.filter((item) => item.tempId !== marker.tempId));
        }
      }

      if (uploadedUrls.length > 0) {
        const latest = urlsRef.current.filter((u) => !u.startsWith("blob:"));
        let next: string[];
        let evictedLast = false;
        if (options?.asCover) {
          const cover = uploadedUrls[0];
          const rest = latest.filter((u) => u !== cover);
          evictedLast = rest.length >= maxImages;
          next = [cover, ...rest].slice(0, maxImages);
        } else {
          const seen = new Set(latest);
          next = [...latest];
          for (const u of uploadedUrls) {
            if (!seen.has(u) && next.length < maxImages) {
              seen.add(u);
              next.push(u);
            }
          }
        }
        urlsRef.current = next;
        onChange(next);
        if (evictedLast) {
          setFeedback({
            type: "ok",
            text: `Nova capa salva! Como o limite é ${maxImages} fotos, a última imagem da galeria foi substituída.`,
          });
          return;
        }
      }

      if (errors.length > 0 && uploadedUrls.length === 0) {
        setFeedback({ type: "err", text: errors[0] });
      } else if (errors.length > 0 && uploadedUrls.length > 0) {
        setFeedback({
          type: "err",
          text: `${uploadedUrls.length} foto(s) salva(s), mas houve erro em ${errors.length}: ${errors[0]}`,
        });
      } else if (uploadedUrls.length > 0) {
        const origin = options?.originLabel ? ` (${options.originLabel})` : "";
        setFeedback({
          type: "ok",
          text:
            uploadedUrls.length === 1
              ? `1 foto enviada e salva no Storage${origin}.`
              : `${uploadedUrls.length} fotos enviadas e salvas no Storage${origin}.`,
        });
      }
    },
    [disabled, maxImages, onChange],
  );

  // Listener global de Ctrl+V (quando o usuário não está digitando em um campo de texto).
  useEffect(() => {
    if (!enableGlobalPaste || disabled) return;
    const onWindowPaste = (event: ClipboardEvent) => {
      if (isEditableTarget(event.target)) return;
      const files = extractClipboardImageFiles(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      void uploadFiles(files, { originLabel: "Ctrl+V" });
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [enableGlobalPaste, disabled, uploadFiles]);

  const handleZonePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const files = extractClipboardImageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    void uploadFiles(files, { originLabel: "Ctrl+V" });
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    dragCounterRef.current += 1;
    setDragging(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setDragging(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    dragCounterRef.current = 0;
    setDragging(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      void uploadFiles(files, { originLabel: "arrastar e soltar" });
    }
  };

  const setAsCover = (index: number) => {
    if (index <= 0 || index >= urls.length) return;
    const target = urls[index];
    onChange([target, ...urls.filter((_, i) => i !== index)]);
  };

  const movePhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= urls.length) return;
    const next = [...urls];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const removePhoto = (index: number) => {
    onChange(urls.filter((_, i) => i !== index));
  };

  const canAddMore = urls.length + pending.length < maxImages;

  return (
    <div className="store-uploader">
      <div
        className={`store-upload-dropzone${dragging ? " is-dragging" : ""}${disabled ? " is-disabled" : ""}`}
        tabIndex={disabled ? -1 : 0}
        role="region"
        aria-label="Área de envio de fotos do produto"
        onPaste={handleZonePaste}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <div className="store-upload-dropzone-copy">
          <strong>
            {dragging
              ? "Solte as imagens aqui para adicionar ao carrossel"
              : `Fotos do carrossel (${urls.length}/${maxImages})`}
          </strong>
          <span>
            Escolha da galeria do celular ou PC, arraste aqui ou pressione <kbd>Ctrl+V</kbd> para colar imagens copiadas.
          </span>
        </div>

        <div className="store-upload-bar">
          <label
            htmlFor={galleryInputId}
            className="button button-primary button-small"
            style={{ cursor: disabled || !canAddMore ? "not-allowed" : "pointer" }}
          >
            <input
              id={galleryInputId}
              type="file"
              accept="image/*"
              multiple
              className="store-upload-input"
              disabled={disabled || !canAddMore}
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                if (selected.length > 0) void uploadFiles(selected, { originLabel: "galeria" });
                e.target.value = "";
              }}
            />
            {uploading ? `Enviando (${pending.length})…` : "Escolher da galeria / dispositivo"}
          </label>

          <label
            htmlFor={coverInputId}
            className="button button-secondary button-small"
            style={{ cursor: disabled ? "not-allowed" : "pointer" }}
          >
            <input
              id={coverInputId}
              type="file"
              accept="image/*"
              className="store-upload-input"
              disabled={disabled}
              onChange={(e) => {
                const selected = Array.from(e.target.files ?? []);
                if (selected.length > 0) void uploadFiles(selected, { asCover: true, originLabel: "capa" });
                e.target.value = "";
              }}
            />
            Definir foto principal (Capa)
          </label>
        </div>
        <small className="muted">
          JPG, PNG, WebP ou foto da galeria do celular · convertida automaticamente para WebP e salva no Storage.
        </small>
      </div>

      {feedback ? (
        <p
          className={`feedback ${feedback.type === "ok" ? "feedback-ok" : "feedback-error"}`}
          role={feedback.type === "ok" ? "status" : "alert"}
          style={{ marginTop: 8, marginBottom: 0 }}
        >
          {feedback.text}
        </p>
      ) : null}

      {(urls.length > 0 || pending.length > 0) && (
        <div className="store-upload-grid" aria-label="Pré-visualização do carrossel de fotos">
          {urls.map((url, idx) => {
            const canPreview = /^(\/(?!\/)|https:\/\/)/i.test(url);
            return (
              <div key={`${url}-${idx}`} className="store-upload-thumb">
                {idx === 0 ? (
                  <span className="store-upload-cover">Capa</span>
                ) : (
                  <span className="store-upload-index">#{idx + 1}</span>
                )}
                {canPreview ? (
                  <Image src={url} alt={`Foto ${idx + 1} do produto`} width={140} height={96} unoptimized />
                ) : (
                  <div className="store-upload-placeholder">URL pendente</div>
                )}
                <div className="store-upload-thumb-actions">
                  <div className="store-upload-thumb-order">
                    <button
                      type="button"
                      className="button button-ghost"
                      title="Mover para a esquerda"
                      aria-label={`Mover foto ${idx + 1} para a esquerda`}
                      onClick={() => movePhoto(idx, -1)}
                      disabled={disabled || idx === 0}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="button button-ghost"
                      title="Mover para a direita"
                      aria-label={`Mover foto ${idx + 1} para a direita`}
                      onClick={() => movePhoto(idx, 1)}
                      disabled={disabled || idx === urls.length - 1}
                    >
                      →
                    </button>
                  </div>
                  {idx > 0 ? (
                    <button
                      type="button"
                      className="button button-ghost"
                      onClick={() => setAsCover(idx)}
                      disabled={disabled}
                    >
                      Capa
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button button-ghost dt-danger"
                    aria-label={`Remover foto ${idx + 1}`}
                    onClick={() => removePhoto(idx)}
                    disabled={disabled}
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}

          {pending.map((item) => (
            <div key={item.tempId} className="store-upload-thumb store-upload-pending" aria-busy="true">
              <span className="store-upload-cover">Enviando…</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.previewUrl} alt={`Enviando ${item.fileName}`} />
              <div className="store-upload-thumb-actions">
                <span className="muted" style={{ fontSize: 10 }}>Otimizando WebP…</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {showManualUrls && (
        <div className="store-upload-manual">
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={() => {
              setManualOpen((v) => {
                const nextOpen = !v;
                if (nextOpen) setManualDraft(urls.join("\n"));
                return nextOpen;
              });
            }}
          >
            {manualOpen ? "Ocultar links manuais" : "Adicionar ou editar links https:// manualmente"}
          </button>
          {manualOpen && (
            <>
              <textarea
                rows={3}
                value={manualDraft}
                onChange={(e) => setManualDraft(e.target.value)}
                onBlur={() => {
                  const next = manualDraft
                    .split("\n")
                    .map((line) => line.trim())
                    .filter((line) => line.length > 0 && !line.toLowerCase().startsWith("blob:"))
                    .slice(0, maxImages);
                  urlsRef.current = next;
                  onChange(next);
                }}
                placeholder={"https://…/foto-principal.webp\nhttps://…/foto-detalhe.webp"}
                disabled={disabled || uploading}
              />
              <button
                type="button"
                className="button button-secondary button-small"
                disabled={disabled || uploading}
                onClick={() => {
                  const next = manualDraft
                    .split("\n")
                    .map((line) => line.trim())
                    .filter((line) => line.length > 0 && !line.toLowerCase().startsWith("blob:"))
                    .slice(0, maxImages);
                  urlsRef.current = next;
                  onChange(next);
                  setManualDraft(next.join("\n"));
                }}
              >
                Aplicar links
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
