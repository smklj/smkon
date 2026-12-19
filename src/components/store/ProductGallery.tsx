"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconClose } from "@/components/store/StoreIcons";
import { galleryImages, wrapIndex, zoomOrigin } from "@/lib/store/gallery";

const HOVER_ZOOM_SCALE = 2;

/**
 * Galeria da PDP: scroll-snap nativo no mobile (com pontos indicadores),
 * miniaturas + lupa no hover no desktop, tela cheia com zoom acessível e
 * carregamento tardio das fotos secundárias após o LCP da foto principal.
 * Mantém exatamente 1 `.pdp-gallery-open` e 1 `.pdp-gallery-image` ativos no DOM.
 */
export function ProductGallery({ images, productName }: { images: string[]; productName: string }) {
  const list = galleryImages(images);
  const [index, setIndex] = useState(0);
  const [hoverOrigin, setHoverOrigin] = useState<{ x: number; y: number } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxZoomed, setLightboxZoomed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const zoomScrollRef = useRef<HTMLDivElement>(null);
  const stageImgRef = useRef<HTMLImageElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef(0);
  const syncingScrollRef = useRef(false);
  const [thumbsReady, setThumbsReady] = useState(false);

  const count = list.length;
  const activeIdx = count > 0 ? wrapIndex(index, count) : 0;

  useEffect(() => {
    const img = stageImgRef.current;
    if (img?.complete) setThumbsReady(true);
    return () => {
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  const scrollToSlide = useCallback((targetIndex: number, smooth = true) => {
    const track = trackRef.current;
    if (!track || track.clientWidth <= 0) return;
    syncingScrollRef.current = true;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isMobile = typeof window !== "undefined" && window.matchMedia("(max-width: 780px)").matches;
    track.scrollTo({
      left: targetIndex * track.clientWidth,
      behavior: smooth && isMobile && !prefersReduced ? "smooth" : "auto",
    });
    window.setTimeout(() => {
      syncingScrollRef.current = false;
    }, smooth && isMobile ? 280 : 60);
  }, []);

  const selectIndex = useCallback(
    (nextIndex: number) => {
      if (count <= 0) return;
      const wrapped = wrapIndex(nextIndex, count);
      setIndex(wrapped);
      scrollToSlide(wrapped, true);
    },
    [count, scrollToSlide],
  );

  const go = useCallback(
    (delta: number) => {
      if (count <= 0) return;
      setIndex((i) => {
        const next = wrapIndex(i + delta, count);
        scrollToSlide(next, true);
        return next;
      });
    },
    [count, scrollToSlide],
  );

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

  const active = list[activeIdx];

  const onTrackScroll = () => {
    if (syncingScrollRef.current) return;
    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const track = trackRef.current;
      if (!track || track.clientWidth <= 0) return;
      const next = wrapIndex(Math.round(track.scrollLeft / track.clientWidth), count);
      setIndex((prev) => (prev === next ? prev : next));
    });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    setHoverOrigin(zoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect()));
  };

  const openLightbox = () => {
    setLightboxZoomed(false);
    setLightboxOpen(true);
  };

  const toggleLightboxZoom = (e: React.MouseEvent<HTMLButtonElement>) => {
    const origin =
      e.detail === 0 ? { x: 50, y: 50 } : zoomOrigin(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
    const next = !lightboxZoomed;
    setLightboxZoomed(next);
    if (next) {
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
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHoverOrigin(null)}
      >
        {count === 1 ? (
          <button
            type="button"
            className="pdp-gallery-open"
            onClick={openLightbox}
            aria-label={`Ampliar foto de ${productName}`}
          >
            {/* Fotos podem vir do Supabase Storage ou de CDN externa; <img> com dimensões evita CLS. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={stageImgRef}
              src={active}
              onLoad={() => setThumbsReady(true)}
              onError={() => setThumbsReady(true)}
              alt={productName}
              width={800}
              height={800}
              draggable={false}
              fetchPriority="high"
              decoding="async"
              className="pdp-gallery-image"
              style={
                hoverOrigin
                  ? { transform: `scale(${HOVER_ZOOM_SCALE})`, transformOrigin: `${hoverOrigin.x}% ${hoverOrigin.y}%` }
                  : undefined
              }
            />
          </button>
        ) : (
          <div
            ref={trackRef}
            className="pdp-gallery-snap-track"
            onScroll={onTrackScroll}
            aria-label={`Galeria de ${productName}`}
          >
            {list.map((url, i) => {
              const isActive = i === activeIdx;
              const canRenderImg = i === 0 || thumbsReady;
              return (
                <div key={url} className="pdp-gallery-snap-slide">
                  <button
                    type="button"
                    className={isActive ? "pdp-gallery-open" : "pdp-gallery-snap-btn"}
                    onClick={openLightbox}
                    aria-label={`Ampliar foto ${i + 1} de ${count} de ${productName}`}
                  >
                    {canRenderImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        ref={i === 0 ? stageImgRef : undefined}
                        src={url}
                        onLoad={i === 0 ? () => setThumbsReady(true) : undefined}
                        onError={i === 0 ? () => setThumbsReady(true) : undefined}
                        alt={`${productName}, foto ${i + 1} de ${count}`}
                        width={800}
                        height={800}
                        draggable={false}
                        fetchPriority={i === 0 ? "high" : "low"}
                        loading={i === 0 ? undefined : "lazy"}
                        decoding="async"
                        className={isActive ? "pdp-gallery-image" : "pdp-gallery-slide-image"}
                        style={
                          isActive && hoverOrigin
                            ? { transform: `scale(${HOVER_ZOOM_SCALE})`, transformOrigin: `${hoverOrigin.x}% ${hoverOrigin.y}%` }
                            : undefined
                        }
                      />
                    ) : (
                      <span className="pdp-gallery-thumb-wait" aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {count > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Foto anterior" className="pdp-gallery-arrow is-prev">
              <IconChevronLeft size={18} />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Próxima foto" className="pdp-gallery-arrow is-next">
              <IconChevronRight size={18} />
            </button>
            <span className="pdp-gallery-counter" aria-hidden="true">
              {activeIdx + 1}/{count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <>
          <div className="pdp-gallery-dots" aria-label="Indicador de fotos">
            {list.map((url, i) => (
              <button
                key={url}
                type="button"
                onClick={() => selectIndex(i)}
                aria-label={`Ir para foto ${i + 1} de ${count}`}
                aria-current={i === activeIdx ? "true" : undefined}
                className={`pdp-gallery-dot${i === activeIdx ? " is-active" : ""}`}
              />
            ))}
          </div>

          <ul className="pdp-gallery-thumbs" aria-label="Fotos do produto">
            {list.map((url, i) => {
              const isActive = i === activeIdx;
              return (
                <li key={url}>
                  <button
                    type="button"
                    onClick={() => selectIndex(i)}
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
        </>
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
                {activeIdx + 1} de {count}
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
                  alt={`${productName}, foto ${activeIdx + 1} de ${count}`}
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
