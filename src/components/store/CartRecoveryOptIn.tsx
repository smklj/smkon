"use client";

import { useEffect, useRef, useState } from "react";
import type { CartItem } from "@/lib/store/types";
import { forgetCartRecovery, readStoredRecovery, saveCartRecovery } from "@/lib/store/cart-recovery-client";

// Mesma regra do servidor (src/lib/commerce/cart-recovery.ts), sem puxar node:crypto para o navegador.
function normalizeRecoveryEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return email.length >= 5 && email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

/**
 * L7 — "me lembre desta sacola por e-mail", no checkout. Desmarcado por padrão (consentimento
 * explícito); só aparece quando a loja tem e-mail + rodada agendada configurados, para não
 * prometer um lembrete que não sai.
 */
export function CartRecoveryOptIn({ email, name, items }: { email: string; name: string; items: CartItem[] }) {
  const [checked, setChecked] = useState(false);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "waiting_email" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const lastSent = useRef<string | null>(null);
  const validEmail = normalizeRecoveryEmail(email);

  // Já autorizado neste aparelho (voltou ao checkout): mostra marcado.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const stored = readStoredRecovery();
      if (stored) {
        setChecked(true);
        setState("saved");
        lastSent.current = stored.email;
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // Marcado: guarda quando o e-mail estiver válido e de novo se ele mudar.
  useEffect(() => {
    if (!checked) return;
    if (!validEmail) {
      const t = window.setTimeout(() => setState("waiting_email"), 0);
      return () => window.clearTimeout(t);
    }
    if (lastSent.current === validEmail) return;
    const t = window.setTimeout(async () => {
      setState("saving");
      const result = await saveCartRecovery({ email: validEmail, name, items });
      if (result.ok) {
        lastSent.current = validEmail;
        setState("saved");
        setMessage(null);
      } else {
        setState("error");
        setMessage(result.message);
      }
    }, 700);
    return () => window.clearTimeout(t);
    // A sacola em si é sincronizada pelo provedor do carrinho quando muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, validEmail]);

  const onToggle = (next: boolean) => {
    setChecked(next);
    setMessage(null);
    if (!next) {
      lastSent.current = null;
      setState("idle");
      void forgetCartRecovery();
    } else {
      setState(validEmail ? "saving" : "waiting_email");
    }
  };

  const status =
    state === "saving"
      ? "Guardando a sacola…"
      : state === "saved"
        ? "Guardada. Se o pedido não for concluído, mandamos um lembrete em 1 hora e um último no dia seguinte."
        : state === "waiting_email"
          ? "Preencha o e-mail acima para guardar a sacola."
          : state === "error"
            ? message
            : null;

  return (
    <div className="chk-recovery chk-span-2">
      <label className="chk-recovery-label">
        <input type="checkbox" checked={checked} onChange={(e) => onToggle(e.target.checked)} aria-describedby="chk-recovery-desc" />
        <span>Se eu não concluir agora, quero um lembrete desta sacola por e-mail</span>
      </label>
      <p id="chk-recovery-desc" className="chk-hint">
        No máximo 2 e-mails, nunca de madrugada, com a saída em 1 clique. Guardamos só o e-mail e os itens, por até 30
        dias.
      </p>
      <p className={`chk-hint chk-recovery-status${state === "error" ? " is-error" : ""}`} role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
