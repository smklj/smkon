"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import type { StoreBanner } from "@/lib/store/types";
import { IconArrowUpRight, IconChevronLeft, IconChevronRight } from "./StoreIcons";

export function HeroBanner({ banners }: { banners: StoreBanner[] }) {
  const activeList = banners.filter((b) => b.active);
  const items = activeList.length > 0 ? activeList : banners;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const draggedEnoughRef = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 780px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (items.length <= 1 || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [items.length, paused]);

  if (items.length === 0) return null;

  const current = items[index % items.length] || items[0];
  const candidateImage = isMobile && current.mobile_image_url ? current.mobile_image_url : current.image_url;
  const resolvedImage =
    !candidateImage || candidateImage === "/brand/brand-identity-board.jpg"
      ? "/brand/hero-luxury-gold.jpg"
      : candidateImage;

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (items.length <= 1 || e.button !== 0) return;
    if ((e.target as HTMLElement)?.closest("a, button")) return;
    dragStartXRef.current = e.clientX;
    draggedEnoughRef.current = false;
    if (stageRef.current) {
      stageRef.current.style.transition = "none";
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignora em eventos sintéticos
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (dragStartXRef.current === null || !stageRef.current) return;
    const delta = e.clientX - dragStartXRef.current;
    if (Math.abs(delta) > 8) draggedEnoughRef.current = true;
    const resisted = Math.max(-90, Math.min(90, delta * 0.35));
    stageRef.current.style.transform = `translate3d(${resisted}px, 0, 0)`;
    stageRef.current.style.opacity = String(Math.max(0.82, 1 - Math.abs(resisted) / 420));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (dragStartXRef.current === null) return;
    const delta = e.clientX - dragStartXRef.current;
    dragStartXRef.current = null;
    if (stageRef.current) {
      stageRef.current.style.transition = "transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease";
      stageRef.current.style.transform = "";
      stageRef.current.style.opacity = "";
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
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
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
      <div className="store-hero-backdrop" aria-hidden="true">
        <Image
          key={resolvedImage}
          src={resolvedImage}
          alt=""
          fill
          sizes="(max-width: 780px) 100vw, 1320px"
          priority
          draggable={false}
          className="store-hero-bg-image"
        />
        <div className="store-hero-scrim" />
      </div>

      <div ref={stageRef} className="store-hero-grid">
        <div className="store-hero-content">
          {current.badge_text && (
            <span className="store-hero-badge">{current.badge_text}</span>
          )}

          <h1 className="store-hero-title">{current.title}</h1>

          {current.subtitle && (
            <p className="store-hero-subtitle">{current.subtitle}</p>
          )}

          <div className="store-hero-actions">
            <Link
              href={current.cta_href || "/loja/produtos"}
              draggable={false}
              className="store-hero-cta"
            >
              <span>{current.cta_text || "Explorar Produtos"}</span>
              <IconArrowUpRight size={15} />
            </Link>
          </div>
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
            <IconChevronLeft size={15} />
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
            <IconChevronRight size={15} />
          </button>
        </div>
      )}
    </section>
  );
}
