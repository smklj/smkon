"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconClose } from "@/components/store/StoreIcons";
import { galleryImages, wrapIndex, zoomOrigin } from "@/lib/store/gallery";

const SWIPE_THRESHOLD_PX = 36;
const HOVER_ZOOM_SCALE = 2;

/**
 * Galeria da PDP (L1, P1-4): miniaturas também no mobile, lupa no hover (mouse), tela cheia com
 * zoom por toque duplo/clique e pinça nativa, teclado (setas e Esc) e sem foto falsa.
 */
export function ProductGallery({ images, productName }: { images: string[]; productName: string }) {
  const list = galleryImages(images);
  const [index, setIndex] = useState(0);
  const [hoverOrigin, setHoverOrigin] = useState<{ x: number; y: number } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const swipeStartX = useRef<number | null>(null);
  const movedRef = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const zoomScrollRef = useRef<HTMLDivElement>(null);
  const stageImgRef = useRef<HTMLImageElement>(null);
  // Miniaturas usam o arquivo inteiro de cada foto (não há redimensionamento no servidor): só
  // começam a baixar depois da foto principal, que é o LCP da PDP (L6). Até lá, o espaço fica
  // reservado com o mesmo tamanho (sem CLS).
  const [thumbsReady, setThumbsReady] = useState(false);

  const count = list.length;

  useEffect(() => {
    // A foto pode ter terminado antes da hidratação (veio no HTML do servidor).
    const img = stageImgRef.current;
    if (img?.complete) setThumbsReady(true);
  }, []);

  const go = useCallback((delta: number) => setIndex((i) => wrapIndex(i + delta, count)), [count]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lightboxOpen && !dialog.open) dialog.showModal();
    if (!lightboxOpen && dialog.open) dialog.close();
  }, [lightboxOpen]);

  if (count === 0) {
    return (
      <div className="pdp-gallery">
        <div className="pdp-gallery-stage is-empty" role="img" aria-label={`${productName}: sem foto cadastrada`}>
          <span>Sem foto cadastrada</span>
        </div>
      </div>
    );
  }

  const active = list[wrapIndex(index, count)];

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    movedRef.current = false;
    if (e.pointerType !== "mouse") swipeStartX.current = e.clientX;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeStartX.current === null) return;
    const delta = e.clientX - swipeStartX.current;
    swipeStartX.current = null;
    if (count > 1 && Math.abs(delta) >= SWIPE_THRESHOLD_PX) {
      movedRef.current = true;
      go(delta < 0 ? 1 : -1);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    setHoverOrigin(zoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()));
  };

  const openLightbox = () => {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    setLightboxZoomed(false);
    setLightboxOpen(true);
  };

  const toggleLightboxZoom = (e: React.MouseEvent<HTMLButtonElement>) => {
    // Teclado (Enter/Espaço) gera clique sem coordenada: amplia a partir do centro.
    const origin =
      e.detail === 0 ? { x: 50, y: 50 } : zoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    const next = !lightboxZoomed;
    setLightboxZoomed(next);
    if (next) {
      // Depois de ampliar, rola até o ponto tocado.
      requestAnimationFrame(() => {
        const box = zoomScrollRef.current;
        if (!box) return;
        box.scrollLeft = (box.scrollWidth - box.clientWidth) * (origin.x / 100);
        box.scrollTop = (box.scrollHeight - box.clientHeight) * (origin.y / 100);
      });
    }
  };

  const onLightboxKey = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setLightboxZoomed(false);
      go(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setLightboxZoomed(false);
      go(-1);
    }
  };

  return (
    <div className="pdp-gallery">
      <div
        className={`pdp-gallery-stage${hoverOrigin ? " is-hover-zoom" : ""}`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHoverOrigin(null)}
      >
        <button
          type="button"
          className="pdp-gallery-open"
          onClick={openLightbox}
          aria-label={`Ampliar foto ${wrapIndex(index, count) + 1} de ${count} de ${productName}`}
        >
          {/* Fotos podem vir do Supabase Storage ou de CDN externa; <img> com dimensões evita CLS. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={stageImgRef}
            key={active}
            src={active}
            onLoad={() => setThumbsReady(true)}
            onError={() => setThumbsReady(true)}
            alt={count > 1 ? `${productName}, foto ${wrapIndex(index, count) + 1} de ${count}` : productName}
            width={800}
            height={800}
            draggable={false}
            fetchPriority={index === 0 ? "high" : "auto"}
            decoding="async"
            className="pdp-gallery-image"
            style={
              hoverOrigin
                ? { transform: `scale(${HOVER_ZOOM_SCALE})`, transformOrigin: `${hoverOrigin.x}% ${hoverOrigin.y}%` }
                : undefined
            }
          />
        </button>

        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className="pdp-gallery-arrow is-prev">
              <IconChevronLeft size={18} />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Próxima foto" className="pdp-gallery-arrow is-next">
              <IconChevronRight size={18} />
            </button>
            <span className="pdp-gallery-counter" aria-hidden="true">
              {wrapIndex(index, count) + 1}/{count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <ul className="pdp-gallery-thumbs" aria-label="Fotos do produto">
          {list.map((url, i) => {
            const isActive = i === wrapIndex(index, count);
            return (
              <li key={url}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Ver foto ${i + 1} de ${count}`}
                  aria-current={isActive ? "true" : undefined}
                  className={`pdp-gallery-thumb${isActive ? " is-active" : ""}`}
                >
                  {thumbsReady ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt="" width={72} height={72} loading="lazy" decoding="async" fetchPriority="low" />
                  ) : (
                    <span className="pdp-gallery-thumb-wait" aria-hidden="true" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <dialog
        ref={dialogRef}
        className="pdp-lightbox"
        aria-label={`Fotos de ${productName}`}
        onClose={() => setLightboxOpen(false)}
        onKeyDown={onLightboxKey}
      >
        {lightboxOpen && (
          <>
            <div className="pdp-lightbox-bar">
              <span>
                {wrapIndex(index, count) + 1} de {count}
                <span className="pdp-lightbox-hint">
                  {lightboxZoomed ? " · toque para reduzir" : " · toque na foto para ampliar"}
                </span>
              </span>
              <button type="button" className="pdp-lightbox-close" onClick={() => setLightboxOpen(false)} aria-label="Fechar fotos">
                <IconClose size={20} />
              </button>
            </div>
            <div ref={zoomScrollRef} className={`pdp-lightbox-stage${lightboxZoomed ? " is-zoomed" : ""}`}>
              <button
                type="button"
                className="pdp-lightbox-zoom"
                onClick={toggleLightboxZoom}
                aria-pressed={lightboxZoomed}
                aria-label={lightboxZoomed ? "Reduzir foto" : "Ampliar foto"}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={active}
                  alt={`${productName}, foto ${wrapIndex(index, count) + 1} de ${count}`}
                  className="pdp-lightbox-image"
                  draggable={false}
                />
              </button>
            </div>
            {count > 1 && (
              <div className="pdp-lightbox-nav">
                <button type="button" onClick={() => { setLightboxZoomed(false); go(-1); }} aria-label="Foto anterior">
                  <IconChevronLeft size={20} />
                </button>
                <button type="button" onClick={() => { setLightboxZoomed(false); go(1); }} aria-label="Próxima foto">
                  <IconChevronRight size={20} />
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
