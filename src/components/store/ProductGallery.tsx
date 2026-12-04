"use client";

import React, { useRef, useState } from "react";
import { IconChevronLeft, IconChevronRight } from "@/components/store/StoreIcons";

export function ProductGallery({
  images,
  productName,
}: {
  images: string[];
  productName: string;
}) {
  const safeImages = images.length > 0 ? images : ["/brand/demo-keyboard.jpg"];
  const [selectedIndex, setSelectedIndex] = useState(0);
  const swipeStartX = useRef<number | null>(null);
  const activeImage = safeImages[selectedIndex] || safeImages[0];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (safeImages.length <= 1) return;
    swipeStartX.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipeStartX.current === null || safeImages.length <= 1) return;
    const delta = e.clientX - swipeStartX.current;
    swipeStartX.current = null;
    if (delta <= -36) {
      setSelectedIndex((prev) => (prev + 1) % safeImages.length);
    } else if (delta >= 36) {
      setSelectedIndex((prev) => (prev - 1 + safeImages.length) % safeImages.length);
    }
  };

  return (
    <div>
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        style={{
          width: "100%",
          aspectRatio: "1 / 1",
          borderRadius: "14px",
          overflow: "hidden",
          background: "#f4f4f5",
          border: "1px solid var(--store-border-strong)",
          marginBottom: "12px",
          position: "relative",
          touchAction: "pan-y",
          userSelect: "none",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={activeImage}
          alt={productName}
          draggable={false}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transition: "transform 0.35s ease",
          }}
        />

        {safeImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setSelectedIndex((prev) => (prev - 1 + safeImages.length) % safeImages.length)}
              aria-label="Foto anterior"
              className="store-gallery-arrow is-prev"
            >
              <IconChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => setSelectedIndex((prev) => (prev + 1) % safeImages.length)}
              aria-label="Próxima foto"
              className="store-gallery-arrow is-next"
            >
              <IconChevronRight size={16} />
            </button>
            <span className="store-gallery-counter">
              {selectedIndex + 1} / {safeImages.length}
            </span>
          </>
        )}
      </div>

      {safeImages.length > 1 && (
        <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
          {safeImages.map((url, i) => {
            const isActive = i === selectedIndex;
            return (
              <button
                key={`${url}-${i}`}
                type="button"
                onClick={() => setSelectedIndex(i)}
                aria-label={`Ver imagem ${i + 1} de ${productName}`}
                style={{
                  padding: 0,
                  background: "none",
                  borderRadius: "8px",
                  border: isActive
                    ? "2px solid var(--store-accent)"
                    : "1px solid var(--store-border)",
                  overflow: "hidden",
                  cursor: "pointer",
                  flexShrink: 0,
                  opacity: isActive ? 1 : 0.72,
                  transition: "all 0.18s ease",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`${productName} miniatura ${i + 1}`}
                  style={{
                    width: "60px",
                    height: "60px",
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
