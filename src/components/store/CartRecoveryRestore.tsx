"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCart } from "@/lib/store/cart-context";
import { buildCartLine } from "@/lib/commerce/cart-lines";
import { formatBRL } from "@/lib/commerce/pricing";
import { PRODUCT_IMAGE_PLACEHOLDER } from "@/lib/store/gallery";
import type { CartItem, StoreProduct } from "@/lib/store/types";

type RestoreResponse = {
  ok: true;
  items: { productId: string; variantId: string | null; quantity: number }[];
  products: StoreProduct[];
  removed: number;
};

type State =
  | { kind: "loading" }
  | { kind: "done"; lines: CartItem[]; removed: number }
  | { kind: "error"; message: string; retry: boolean };

/** Monta as linhas com as mesmas regras da sacola (estoque, variação ativa, preço de agora). */
function toCartLines(data: RestoreResponse): { lines: CartItem[]; dropped: number } {
  const byId = new Map(data.products.map((p) => [p.id, p]));
  const lines: CartItem[] = [];
  let dropped = 0;
  for (const item of data.items) {
    const product = byId.get(item.productId);
    const variant = product && item.variantId ? (product.variants ?? []).find((v) => v.id === item.variantId) ?? null : null;
    const built = product ? buildCartLine(product, variant, item.quantity) : null;
    if (built?.ok) lines.push(built.item);
    else dropped += 1;
  }
  return { lines, dropped };
}

/** Clique da pessoa: aí sim os lembretes param (keepalive: a navegação não corta o envio). */
function confirmRestore(token: string) {
  try {
    void fetch("/api/store/cart-recovery/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, confirm: true }),
      keepalive: true,
    });
  } catch {
    // Sem rede: no pior caso chega mais um lembrete (no máximo 2 no total).
  }
}

/**
 * L7 — "Voltar para a sacola" do e-mail. Abrir a página só traz os itens; os lembretes param no
 * clique em "Ir para o pagamento" ou "Ver sacola" (verificador de link que executa JavaScript
 * não clica). Repetir o link não dobra a sacola.
 */
export function CartRecoveryRestore({ token }: { token: string | null }) {
  const { mergeLines } = useCart();
  const [state, setState] = useState<State>(
    token ? { kind: "loading" } : { kind: "error", message: "Este link está incompleto. Abra de novo o botão do e-mail.", retry: false },
  );
  const started = useRef(false);

  const restore = useCallback(async () => {
    if (!token) return;
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/store/cart-recovery/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, confirm: false }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<RestoreResponse> & { error?: string; code?: string };
      if (!res.ok || !data.ok) {
        setState({
          kind: "error",
          message: data.error ?? "Não conseguimos abrir a sacola agora.",
          retry: res.status >= 500 || res.status === 429,
        });
        return;
      }
      const { lines, dropped } = toCartLines(data as RestoreResponse);
      mergeLines(lines);
      setState({ kind: "done", lines, removed: (data.removed ?? 0) + dropped });
    } catch {
      setState({ kind: "error", message: "Sem conexão. Confira a internet e tente de novo.", retry: true });
    }
  }, [token, mergeLines]);

  useEffect(() => {
    if (started.current || !token) return;
    started.current = true;
    const t = window.setTimeout(() => void restore(), 0);
    return () => window.clearTimeout(t);
  }, [restore, token]);

  if (state.kind === "loading") {
    return (
      <section className="recovery-card" aria-busy="true">
        <span className="sr-only">Abrindo a sua sacola…</span>
        <div className="recovery-skel recovery-skel-title" />
        <div className="recovery-skel" />
        <div className="recovery-skel" />
      </section>
    );
  }

  if (state.kind === "error") {
    return (
      <section className="recovery-card" aria-labelledby="recovery-title">
        <h1 id="recovery-title">Não deu para abrir a sacola</h1>
        <p className="recovery-error" role="alert">
          {state.message}
        </p>
        <div className="recovery-actions">
          {state.retry && (
            <button type="button" className="cart-btn cart-btn-primary" onClick={() => void restore()}>
              Tentar de novo
            </button>
          )}
          <Link href="/loja/produtos" className={`cart-btn${state.retry ? "" : " cart-btn-primary"}`}>
            Ver produtos
          </Link>
        </div>
      </section>
    );
  }

  if (state.lines.length === 0) {
    return (
      <section className="recovery-card" aria-labelledby="recovery-title">
        <h1 id="recovery-title">Os itens desta sacola não estão mais disponíveis</h1>
        <p>Eles saíram da loja ou esgotaram desde que você montou a sacola. Não mandamos mais lembretes sobre ela.</p>
        <div className="recovery-actions">
          <Link href="/loja/produtos" className="cart-btn cart-btn-primary">
            Ver produtos
          </Link>
        </div>
      </section>
    );
  }

  const subtotal = state.lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  return (
    <section className="recovery-card" aria-labelledby="recovery-title">
      <h1 id="recovery-title">Sua sacola está de volta</h1>
      <p>
        Conferimos preço e estoque agora. Subtotal: <strong>{formatBRL(subtotal)}</strong>, frete calculado no checkout.
      </p>
      <ul className="recovery-lines">
        {state.lines.map((l) => (
          <li key={`${l.productId}:${l.variantId ?? ""}`}>
            <Image src={l.imageUrl || PRODUCT_IMAGE_PLACEHOLDER} alt="" width={56} height={56} sizes="56px" />
            <span className="recovery-line-name">
              {l.name}
              <span className="recovery-line-meta">
                {l.variantLabel ? `${l.variantLabel} · ` : ""}
                {l.quantity} {l.quantity === 1 ? "unidade" : "unidades"}
              </span>
            </span>
            <span className="recovery-line-price">{formatBRL(l.priceCents * l.quantity)}</span>
          </li>
        ))}
      </ul>
      {state.removed > 0 && (
        <p className="recovery-note" role="status">
          {state.removed === 1
            ? "1 item saiu da loja ou esgotou e ficou de fora."
            : `${state.removed} itens saíram da loja ou esgotaram e ficaram de fora.`}
        </p>
      )}
      <div className="recovery-actions">
        <Link href="/loja/checkout" className="cart-btn cart-btn-primary" onClick={() => token && confirmRestore(token)}>
          Ir para o pagamento
        </Link>
        <Link href="/loja/carrinho" className="cart-btn" onClick={() => token && confirmRestore(token)}>
          Ver sacola
        </Link>
      </div>
      <p className="recovery-note">Ao continuar daqui, os lembretes desta sacola param.</p>
    </section>
  );
}
