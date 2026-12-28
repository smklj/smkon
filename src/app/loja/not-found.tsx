import Link from "next/link";
import type { Metadata } from "next";
import { IconArrowUpRight, IconPackage } from "@/components/store/StoreIcons";

export const metadata: Metadata = {
  title: "Página não encontrada",
  robots: { index: false, follow: true },
};

export default function LojaNotFound() {
  return (
    <section className="store-state-shell" aria-labelledby="store-404-title">
      <div className="store-state-card">
        <span className="store-state-icon" aria-hidden="true">
          <IconPackage size={24} />
        </span>
        <span className="store-section-kicker">Erro 404</span>
        <h1 id="store-404-title" className="store-state-title">
          Não encontramos esta página
        </h1>
        <p className="store-state-desc">
          O link pode estar desatualizado ou o produto foi removido do catálogo. Você pode explorar os produtos disponíveis ou falar com nosso suporte.
        </p>
        <div className="store-state-actions">
          <Link href="/loja/produtos" className="store-btn store-btn-primary">
            <span>Explorar catálogo</span>
            <IconArrowUpRight size={15} />
          </Link>
          <Link href="/" className="store-btn store-btn-secondary">
            Voltar ao início
          </Link>
          <Link href="/loja/suporte" className="store-section-link">
            <span>Central de suporte</span>
            <IconArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </section>
  );
}
