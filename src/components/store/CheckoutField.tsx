"use client";

import type { InputHTMLAttributes, ReactNode, Ref } from "react";

/**
 * Campo do checkout (L4): rótulo visível, dica opcional e erro ligado por aria-describedby.
 * O erro só aparece depois que a pessoa sai do campo (ou tenta enviar), nunca enquanto digita
 * pela primeira vez.
 */
export function CheckoutField({
  id,
  label,
  error,
  hint,
  optional,
  className,
  children,
  ref,
  ...input
}: {
  id: string;
  label: string;
  error?: string | null;
  hint?: ReactNode;
  optional?: boolean;
  className?: string;
  children?: ReactNode;
  ref?: Ref<HTMLInputElement>;
} & InputHTMLAttributes<HTMLInputElement>) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`chk-field${error ? " is-invalid" : ""}${className ? ` ${className}` : ""}`}>
      <label htmlFor={id} className="chk-label">
        {label}
        {optional && <span className="chk-optional"> (opcional)</span>}
      </label>
      {children ?? (
        <input ref={ref} id={id} className="chk-input" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...input} />
      )}
      {error && (
        <p id={errorId} className="chk-error">
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={hintId} className="chk-hint">
          {hint}
        </p>
      )}
    </div>
  );
}
