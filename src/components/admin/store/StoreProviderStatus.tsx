import Link from "next/link";
import { Badge } from "@/components/ui/PageHeader";

/** Status já calculado no servidor (src/lib/integrations/center.ts → storeProviderStatus). */
export type StoreProviderStatusItem = {
  id: string;
  title: string;
  label: string;
  tone: "ok" | "warn" | "danger" | "neutral" | "info";
  note: string;
};

/**
 * Status real dos provedores que a Loja usa, no lugar do antigo "Ativo" fixo.
 * Sem importar o catálogo no cliente: ele lê variáveis de servidor e chaves de cifragem.
 */
export function StoreProviderStatus({ items, restricted = false }: { items: StoreProviderStatusItem[]; restricted?: boolean }) {
  return (
    <div className="store-provider-status">
      <div className="store-provider-status-head">
        <h3>Provedores da loja</h3>
        <Link className="link" href="/admin/integracoes">
          Configurar e testar na Central de Integrações
        </Link>
      </div>
      {restricted ? (
        <p className="row-meta">O status das credenciais é visível só para owner e admin do workspace.</p>
      ) : items.length === 0 ? (
        <p className="row-meta">Status indisponível agora. Abra a Central de Integrações para conferir.</p>
      ) : (
        <ul className="rows">
          {items.map((item) => (
            <li key={item.id} className="row row-top">
              <div className="row-main">
                <p className="row-title">{item.title}</p>
                <p className="row-meta">{item.note}</p>
              </div>
              <Badge tone={item.tone}>{item.label}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
