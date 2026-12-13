import Link from "next/link";
import { IconShield } from "@/components/store/StoreIcons";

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
    <div style={{ maxWidth: "780px", margin: "1rem auto 3rem" }}>
      <article className="store-flow-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.65rem",
            marginBottom: "0.75rem",
            color: "#9a6e08",
            fontSize: "0.75rem",
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
          }}
        >
          <IconShield size={15} />
          <span>{kicker}</span>
        </div>

        <h1 style={{ fontSize: "1.65rem", fontWeight: 800, color: "#09090b", margin: "0 0 0.4rem" }}>
          {title}
        </h1>
        <p style={{ fontSize: "0.8rem", color: "#71717a", margin: "0 0 1.75rem" }}>
          Última atualização: {updatedAt}
        </p>

        <div style={{ display: "grid", gap: "1.25rem" }}>
          {sections.map((sec) => (
            <section key={sec.heading} id={sec.id} style={sec.id ? { scrollMarginTop: "88px" } : undefined}>
              <h2 style={{ fontSize: "1.02rem", fontWeight: 700, color: "#09090b", margin: "0 0 0.4rem" }}>
                {sec.heading}
              </h2>
              <p style={{ fontSize: "0.9rem", color: "#3f3f46", lineHeight: 1.68, margin: 0, whiteSpace: "pre-line" }}>
                {sec.body}
              </p>
            </section>
          ))}
        </div>

        <div
          style={{
            marginTop: "2rem",
            paddingTop: "1.15rem",
            borderTop: "1px solid rgba(9, 9, 11, 0.08)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            fontSize: "0.84rem",
          }}
        >
          <Link href="/loja/produtos" className="store-btn store-btn-secondary">
            Voltar ao Catálogo
          </Link>
          <Link href="/loja/rastrear" style={{ color: "#9a6e08", fontWeight: 700, textDecoration: "none" }}>
            Central de Pedidos →
          </Link>
        </div>
      </article>
    </div>
  );
}
