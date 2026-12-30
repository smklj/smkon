import { Badge } from "@/components/ui/PageHeader";
import {
  KIND_LABEL,
  STATE_LABEL,
  STATE_TONE,
  centerSummary,
  groupByCategory,
  type CredentialField,
  type IntegrationItem,
  type WorkspaceIntegrations,
} from "@/lib/integrations/center";
import type { SecurityAdminSummary } from "@/lib/integrations/core/diagnostics";
import type { ProviderAuthType, ProviderCategory, ProviderDiagnosticStatus } from "@/lib/integrations/core/adapter";
import { IntegrationMetricsBar } from "./IntegrationMetricsBar";
import { MetricoolCredentialsForm } from "./MetricoolCredentialsForm";
import { RefreshButton } from "./RefreshButton";
import { TestConnectionButton } from "./TestConnectionButton";

export type HubMeta = {
  id: string;
  displayName: string;
  category: ProviderCategory;
  authType: ProviderAuthType;
  requiresExternalApproval: boolean;
  developerPortalUrl: string;
};

const HUB_STATUS_LABEL: Record<ProviderDiagnosticStatus, string> = {
  operational: "Credenciais configuradas",
  ready_for_credentials: "Aguardando credenciais",
  pending_platform_review: "Em revisão da plataforma",
  action_required: "Ação necessária",
  not_implemented: "Não implementado",
  needs_investigation: "Verificar",
};

const HUB_STATUS_TONE: Record<ProviderDiagnosticStatus, "ok" | "warn" | "danger" | "neutral" | "info"> = {
  operational: "ok",
  ready_for_credentials: "warn",
  pending_platform_review: "info",
  action_required: "danger",
  not_implemented: "neutral",
  needs_investigation: "warn",
};

const HUB_CATEGORY_LABEL: Record<ProviderCategory, string> = {
  social: "Social",
  marketplace: "Marketplace",
  affiliate: "Afiliados",
  payment: "Pagamentos",
  ads: "Mídia Paga",
};

const AUTH_TYPE_LABEL: Record<ProviderAuthType, string> = {
  oauth2: "OAuth 2.0",
  api_key: "API Key",
  sigv4: "AWS SigV4",
  hybrid: "Híbrido",
};

function FieldChip({ field }: { field: CredentialField }) {
  const status = !field.valid ? "inválida" : field.present ? null : field.required ? "falta" : "opcional";
  return (
    <li className={`integration-field${!field.valid ? " is-invalid" : !field.present && field.required ? " is-missing" : ""}`}>
      <code>{field.name}</code>
      <span className="integration-field-meta">
        {KIND_LABEL[field.kind]} · {field.display}
        {status ? <strong> · {status}</strong> : null}
      </span>
    </li>
  );
}

function Row({ item, workspace }: { item: IntegrationItem; workspace: WorkspaceIntegrations }) {
  const titleId = `integracao-${item.id}`;
  return (
    <li className="row row-top integration-row" aria-labelledby={titleId}>
      <div className="row-main">
        <div className="integration-head">
          <p className="row-title" id={titleId}>{item.title}</p>
          <Badge tone={STATE_TONE[item.state]}>{STATE_LABEL[item.state]}</Badge>
        </div>
        <p className="row-meta">{item.purpose}</p>
        {item.fields.length ? (
          <ul className="integration-fields" aria-label={`Credenciais de ${item.title}`}>
            {item.fields.map((field) => (
              <FieldChip key={field.name} field={field} />
            ))}
          </ul>
        ) : null}
        {item.notes.length ? (
          <ul className="integration-notes">
            {item.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
        {item.id === "metricool" && item.fields.slice(0, 2).every((field) => field.present && field.valid) ? (
          <div className="integration-actions">
            <MetricoolCredentialsForm hasCredential={workspace.metricool?.status === "connected"} />
          </div>
        ) : null}
      </div>
      <div className="integration-side">
        {item.testId ? (
          <TestConnectionButton testId={item.testId} title={item.title} />
        ) : item.testBlockedReason ? (
          <p className="row-meta integration-blocked">{item.testBlockedReason}</p>
        ) : null}
      </div>
    </li>
  );
}

/** Lista da Central de Integrações (servidor). Recebe o catálogo já calculado. */
export function IntegrationCenter({
  items,
  workspace,
  diagnostics,
  hubsMeta = [],
}: {
  items: IntegrationItem[];
  workspace: WorkspaceIntegrations;
  diagnostics?: SecurityAdminSummary;
  hubsMeta?: HubMeta[];
}) {
  const summary = centerSummary(items);
  const metaById = new Map(hubsMeta.map((h) => [h.id, h]));

  return (
    <div className="integrations">
      <IntegrationMetricsBar items={items} workspace={workspace} />

      {diagnostics ? (
        <section className="panel hub-matrix-panel" id="hubs-17" aria-labelledby="hubs-17-titulo">
          <div className="hub-matrix-header">
            <div>
              <p className="eyebrow">Ecossistema Omnichannel · {diagnostics.total} Hubs Conectáveis</p>
              <h2 className="subheading integration-group-title" id="hubs-17-titulo" style={{ marginTop: "4px" }}>
                Matriz dos 17 Hubs de Integração
              </h2>
            </div>
            <div className="hub-matrix-pills">
              <Badge tone={diagnostics.encryptionKeyConfigured ? "ok" : "warn"}>
                {diagnostics.encryptionKeyConfigured ? "Cofre AES-256-GCM ativo" : "Chave AES-256-GCM pendente"}
              </Badge>
              <Badge tone="ok">{diagnostics.operational} com credenciais</Badge>
              <Badge tone="warn">{diagnostics.ready_for_credentials} aguardando credenciais</Badge>
              {diagnostics.pending_platform_review > 0 ? (
                <Badge tone="info">{diagnostics.pending_platform_review} em revisão</Badge>
              ) : null}
            </div>
          </div>

          <div className="hub-grid">
            {diagnostics.providers.map((provider) => {
              const meta = metaById.get(provider.providerId);
              return (
                <article key={provider.providerId} className={`hub-card hub-card-${provider.status}`}>
                  <div className="hub-card-top">
                    <div>
                      <span className="hub-cat">
                        {meta ? `${HUB_CATEGORY_LABEL[meta.category]} · ${AUTH_TYPE_LABEL[meta.authType]}` : provider.providerId}
                      </span>
                      <h3 className="hub-title">{meta?.displayName ?? provider.providerId}</h3>
                    </div>
                    <Badge tone={HUB_STATUS_TONE[provider.status]}>{HUB_STATUS_LABEL[provider.status]}</Badge>
                  </div>
                  <p className="hub-reason">{provider.reason}</p>
                  <div className="hub-env-list">
                    {provider.configuredEnvKeys.map((key) => (
                      <code key={key} className="hub-env-chip is-ok">{key}</code>
                    ))}
                    {provider.missingEnvKeys.map((key) => (
                      <code key={key} className="hub-env-chip is-missing">{key}</code>
                    ))}
                  </div>
                  <div className="hub-card-foot">
                    <span className="hub-webhook">
                      Webhook: <strong>{provider.webhookConfigured ? "Configurado" : "Opcional / Pendente"}</strong>
                    </span>
                    {meta?.developerPortalUrl ? (
                      <a
                        className="link"
                        href={meta.developerPortalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Portal Dev ↗
                      </a>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <p className="readiness-summary">
        <strong>
          {summary.connected} de {summary.total}
        </strong>{" "}
        integrações conectadas neste ambiente
        {summary.attention ? ` · ${summary.attention} ${summary.attention === 1 ? "precisa" : "precisam"} de atenção` : " · nada pendente"}. Secrets
        do servidor ficam no Worker da Cloudflare (Workers &amp; Pages → smkon → Settings → Variables and Secrets) e valem no próximo deploy;
        variáveis de build (NEXT_PUBLIC_*) ficam nos GitHub Secrets do workflow de deploy.
      </p>
      {!workspace.readable ? (
        <div className="feedback feedback-error integration-load-error" role="alert">
          <span>
            Não foi possível ler as conexões do workspace agora: o status do Metricool, do Mercado Livre e da Hotmart pode estar
            desatualizado.
          </span>
          <RefreshButton />
        </div>
      ) : null}
      {groupByCategory(items).map((group) => (
        <section key={group.category} className="panel" aria-labelledby={`grupo-${group.category}`}>
          <h2 className="subheading integration-group-title" id={`grupo-${group.category}`}>
            {group.label}
          </h2>
          <ul className="rows">
            {group.items.map((item) => (
              <Row key={item.id} item={item} workspace={workspace} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
