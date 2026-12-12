import type { StoreDigitalDeliveryView } from "@/lib/store/types";
import { formatDeliveryDate } from "@/lib/commerce/digital-delivery";
import { IconArrowUpRight, IconZap } from "@/components/store/StoreIcons";

const STATE_TEXT: Record<StoreDigitalDeliveryView["state"], string> = {
  available: "",
  expired: "Prazo encerrado. Fale com o atendimento informando o número do pedido.",
  limit_reached: "Acessos esgotados. Fale com o atendimento se precisar baixar de novo.",
  revoked: "Acesso encerrado.",
};

/** L4 — downloads do pedido pago. O botão passa pela rota do pedido, que confere o acesso e conta o uso. */
export function OrderDigitalDeliveries({
  deliveries,
  hasDigitalItems,
  emailReady,
}: {
  deliveries: StoreDigitalDeliveryView[];
  hasDigitalItems: boolean;
  emailReady: boolean;
}) {
  if (!hasDigitalItems) return null;

  return (
    <section className="store-flow-card order-digital" aria-labelledby="order-digital-title">
      <div className="store-flow-card-head">
        <h2 className="store-flow-card-title" id="order-digital-title">
          <IconZap size={18} />
          Seus downloads
        </h2>
      </div>

      {deliveries.length === 0 ? (
        <p className="order-digital-empty">
          O pagamento foi confirmado e o acesso está sendo gerado. Atualize esta página em alguns instantes.
        </p>
      ) : (
        <ul className="order-digital-list">
          {deliveries.map((d) => {
            const remaining = Math.max(0, d.max_downloads - d.download_count);
            return (
              <li key={d.id} className="order-digital-item">
                <div className="order-digital-meta">
                  <strong>{d.product_name}</strong>
                  {d.state === "available" ? (
                    <span>
                      {remaining} de {d.max_downloads} acessos restantes · vale até {formatDeliveryDate(d.expires_at)}
                    </span>
                  ) : (
                    <span className="order-digital-blocked">{STATE_TEXT[d.state]}</span>
                  )}
                </div>
                {d.state === "available" && (
                  <a href={d.download_url} className="store-btn store-btn-primary order-digital-btn" rel="nofollow">
                    Baixar
                    <IconArrowUpRight size={14} />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="order-digital-note">
        {emailReady
          ? "Os links também são enviados para o e-mail da compra; se não chegarem, baixe por aqui. Eles são pessoais: não compartilhe."
          : "Os downloads ficam nesta página, que só abre para quem comprou (no mesmo aparelho ou confirmando o e-mail)."}
      </p>
    </section>
  );
}
