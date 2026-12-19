"use client";

import React, { useEffect, useId } from "react";

type AdminModalProps = {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number;
};

export function AdminModal({
  open,
  title,
  description,
  onClose,
  children,
  maxWidth = 640,
}: AdminModalProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0, 0, 0, 0.72)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className="panel"
        style={{
          width: "100%",
          maxWidth: `${maxWidth}px`,
          maxHeight: "90vh",
          overflowY: "auto",
          margin: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          <div>
            <h2 id={titleId} style={{ margin: 0, fontSize: "1.15rem" }}>
              {title}
            </h2>
            {description ? (
              <p id={descId} className="row-meta" style={{ marginTop: "4px" }}>
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={onClose}
            aria-label="Fechar janela"
          >
            Fechar
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
