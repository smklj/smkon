"use client";

import Link from "next/link";
import { useState } from "react";

/**
 * L7 — sair dos lembretes de sacola. Abrir a página não age (verificador de link): é o botão
 * que registra. A saída vale para todos os lembretes de sacola desta loja, sem prazo.
 */
export function CartRecoveryOptOut({ token }: { token: string | null }) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const submit = async () => {
    if (!token) return;
    setState("sending");
    setMessage(null);
    try {
      const res = await fetch("/api/store/cart-recovery/opt-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setState("error");
        setMessage(data.error ?? "Não conseguimos registrar agora. Tente de novo.");
        return;
      }
      setState("done");
    } catch {
      setState("error");
      setMessage("Sem conexão. Confira a internet e tente de novo.");
    }
  };

  if (!token) {
    return (
      <section className="recovery-card" aria-labelledby="optout-title">
        <h1 id="optout-title">Link incompleto</h1>
        <p className="recovery-error" role="alert">
          Abra de novo o link “Não quero mais lembretes” do e-mail.
        </p>
        <div className="recovery-actions">
          <Link href="/loja" className="cart-btn">
            Ir para a loja
          </Link>
        </div>
      </section>
    );
  }

  if (state === "done") {
    return (
      <section className="recovery-card" aria-labelledby="optout-title">
        <h1 id="optout-title">Pronto, sem mais lembretes</h1>
        <p role="status">
          Você não recebe mais lembretes de sacola desta loja. E-mails de pedidos que você fizer (confirmação, download,
          entrega) continuam chegando.
        </p>
        <div className="recovery-actions">
          <Link href="/loja" className="cart-btn">
            Ir para a loja
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="recovery-card" aria-labelledby="optout-title">
      <h1 id="optout-title">Parar os lembretes de sacola?</h1>
      <p>
        Você marcou no checkout que queria um lembrete se não concluísse a compra. Ao confirmar, nenhum lembrete de sacola
        desta loja é enviado de novo para este e-mail.
      </p>
      {state === "error" && message && (
        <p className="recovery-error" role="alert">
          {message}
        </p>
      )}
      <div className="recovery-actions">
        <button type="button" className="cart-btn cart-btn-primary" onClick={() => void submit()} disabled={state === "sending"}>
          {state === "sending" ? "Registrando…" : "Parar os lembretes"}
        </button>
        <Link href="/loja" className="cart-btn">
          Voltar para a loja
        </Link>
      </div>
    </section>
  );
}
