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
import { IntegrationMetricsBar } from "./IntegrationMetricsBar";
import { MetricoolCredentialsForm } from "./MetricoolCredentialsForm";
import { RefreshButton } from "./RefreshButton";
import { TestConnectionButton } from "./TestConnectionButton";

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
export function IntegrationCenter({ items, workspace }: { items: IntegrationItem[]; workspace: WorkspaceIntegrations }) {
  const summary = centerSummary(items);
  return (
    <div className="integrations">
      <IntegrationMetricsBar items={items} workspace={workspace} />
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
