"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { StoreBanner } from "@/lib/store/types";
import { IconArrowUpRight, IconChevronLeft, IconChevronRight } from "./StoreIcons";

export function HeroBanner({ banners }: { banners: StoreBanner[] }) {
  const activeList = banners.filter((b) => b.active);
  const items = activeList.length > 0 ? activeList : banners;
  const [index, setIndex] = useState(0);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const draggedEnoughRef = useRef(false);

  if (items.length === 0) return null;

  const current = items[index % items.length] || items[0];
  const resolvedImage =
    !current.image_url || current.image_url === "/brand/brand-identity-board.jpg"
      ? "/brand/hero-luxury-gold.jpg"
      : current.image_url;

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (items.length <= 1 || e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest("a, button")) return;
    dragStartXRef.current = e.clientX;
    draggedEnoughRef.current = false;
    if (gridRef.current) {
      gridRef.current.style.transition = "none";
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignora em eventos sintéticos
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (dragStartXRef.current === null || !gridRef.current) return;
    const delta = e.clientX - dragStartXRef.current;
    if (Math.abs(delta) > 8) draggedEnoughRef.current = true;
    const resisted = Math.max(-140, Math.min(140, delta * 0.45));
    gridRef.current.style.transform = `translate3d(${resisted}px, 0, 0)`;
    gridRef.current.style.opacity = String(Math.max(0.76, 1 - Math.abs(resisted) / 420));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (dragStartXRef.current === null) return;
    const delta = e.clientX - dragStartXRef.current;
    dragStartXRef.current = null;
    if (gridRef.current) {
      gridRef.current.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease";
      gridRef.current.style.transform = "";
      gridRef.current.style.opacity = "";
    }

    if (delta <= -45) {
      setIndex((prev) => (prev + 1) % items.length);
    } else if (delta >= 45) {
      setIndex((prev) => (prev - 1 + items.length) % items.length);
    }
  };

  return (
    <section
      className="store-hero"
      aria-label="Destaques principais"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClickCapture={(e) => {
        if (draggedEnoughRef.current) {
          e.preventDefault();
          e.stopPropagation();
          draggedEnoughRef.current = false;
        }
      }}
      data-draggable={items.length > 1 ? "true" : undefined}
    >
      <div ref={gridRef} className="store-hero-grid">
        <div className="store-hero-content">
          {current.badge_text && (
            <span className="store-hero-badge">{current.badge_text}</span>
          )}

          <h1 className="store-hero-title">{current.title}</h1>

          {current.subtitle && (
            <p className="store-hero-subtitle">{current.subtitle}</p>
          )}

          <div className="store-hero-actions">
            <Link href={current.cta_href || "/loja/produtos"} draggable={false} className="store-btn store-btn-primary">
              <span>{current.cta_text || "Explorar Produtos"}</span>
              <IconArrowUpRight size={15} />
            </Link>
          </div>
        </div>

        <div className="store-hero-media">
          <Image
            key={resolvedImage}
            src={resolvedImage}
            alt={current.title}
            width={700}
            height={420}
            priority
            draggable={false}
            className="store-hero-image"
          />
        </div>
      </div>

      {items.length > 1 && (
        <div className="store-hero-controls">
          <button
            type="button"
            className="store-hero-arrow"
            aria-label="Banner anterior"
            onClick={() => setIndex((prev) => (prev - 1 + items.length) % items.length)}
          >
            <IconChevronLeft size={16} />
          </button>

          <div className="store-hero-dots" role="tablist" aria-label="Selecionar banner">
            {items.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={`Banner ${i + 1}`}
                onClick={() => setIndex(i)}
                className={i === index ? "store-hero-dot active" : "store-hero-dot"}
              />
            ))}
          </div>

          <button
            type="button"
            className="store-hero-arrow"
            aria-label="Próximo banner"
            onClick={() => setIndex((prev) => (prev + 1) % items.length)}
          >
            <IconChevronRight size={16} />
          </button>
        </div>
      )}
    </section>
  );
}
