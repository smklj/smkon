"use client";

import { forwardRef, useState } from "react";

export interface SmkMenuButtonProps {
  isOpen?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  controlsId?: string;
  className?: string;
}

export const SmkMenuButton = forwardRef<HTMLButtonElement, SmkMenuButtonProps>(
  function SmkMenuButton({ isOpen = false, onToggle, controlsId, className = "" }, ref) {
    const [internalOpen, setInternalOpen] = useState(false);
    const controlled = onToggle !== undefined;
    const open = controlled ? isOpen : internalOpen;

    const handleClick = () => {
      const next = !open;
      if (!controlled) setInternalOpen(next);
      onToggle?.(next);
    };

    return (
      <button
        ref={ref}
        type="button"
        className={`smk-menu-btn ${open ? "is-open" : ""} ${className}`.trim()}
        onClick={handleClick}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={controlsId}
        aria-label={open ? "Fechar menu de navegação" : "Abrir menu de navegação"}
      >
        <svg className="smk-menu-icon" viewBox="0 0 100 100" fill="none" aria-hidden="true">
          <path className="smk-menu-icon-line smk-menu-icon-line-top" d="M 28 36 H 72" />
          <path className="smk-menu-icon-line smk-menu-icon-line-middle" d="M 28 50 H 72" />
          <path className="smk-menu-icon-line smk-menu-icon-line-bottom" d="M 28 64 H 72" />
        </svg>
      </button>
    );
  },
);
