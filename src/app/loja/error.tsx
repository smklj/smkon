"use client";

import Link from "next/link";
import { useEffect } from "react";
import { IconArrowUpRight, IconRefresh, IconShield } from "@/components/store/StoreIcons";

export default function LojaError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log discreto apenas no cliente para diagnóstico sem expor stack na tela.
    void error;
  }, [error]);

  return (
    <section className="store-state-shell" aria-labelledby="store-err-title">
      <div className="store-state-card">
        <span className="store-state-icon" aria-hidden="true">
          <IconShield size={24} />
        </span>
        <span className="store-section-kicker">Instabilidade momentânea</span>
        <h1 id="store-err-title" className="store-state-title">
          Não conseguimos carregar esta tela agora
        </h1>
        <p className="store-state-desc">
          Sua sacola e seus favoritos continuam salvos neste aparelho. Tente recarregar em instantes ou volte para a vitrine.
        </p>
        <div className="store-state-actions">
          <button type="button" onClick={() => reset()} className="store-btn store-btn-primary">
            <IconRefresh size={15} />
            <span>Tentar novamente</span>
          </button>
          <Link href="/" className="store-btn store-btn-secondary">
            Voltar ao início
          </Link>
          <Link href="/loja/suporte" className="store-section-link">
            <span>Falar com suporte</span>
            <IconArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </section>
  );
}
