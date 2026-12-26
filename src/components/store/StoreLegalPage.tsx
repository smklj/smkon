import Link from "next/link";
import { IconArrowUpRight, IconShield } from "@/components/store/StoreIcons";

export function StoreLegalPage({
  kicker,
  title,
  updatedAt,
  sections,
}: {
  kicker: string;
  title: string;
  updatedAt: string;
  sections: Array<{ heading: string; body: string; id?: string }>;
}) {
  return (
    <div className="store-legal-shell">
      <article className="store-flow-card store-legal-card">
        <div className="store-legal-kicker">
          <IconShield size={14} />
          <span>{kicker}</span>
        </div>

        <h1 className="store-legal-title">{title}</h1>
        <p className="store-legal-updated">Última atualização: {updatedAt}</p>

        <div className="store-legal-sections">
          {sections.map((sec) => (
            <section key={sec.heading} id={sec.id} className="store-legal-section">
              <h2>{sec.heading}</h2>
              <p>{sec.body}</p>
            </section>
          ))}
        </div>

        <div className="store-legal-foot">
          <Link href="/loja/produtos" className="store-btn store-btn-secondary store-btn-sm">
            Voltar ao Catálogo
          </Link>
          <Link href="/loja/rastrear" className="store-section-link">
            <span>Central de Pedidos</span>
            <IconArrowUpRight size={13} />
          </Link>
        </div>
      </article>
    </div>
  );
}
