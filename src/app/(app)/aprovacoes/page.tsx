import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { Badge, PageHeader, SectionHeading } from "@/components/ui/PageHeader";
import { failureReason } from "@/lib/agents/detail";
import { AGENT_LABEL, isAgentKind, missionSkipReason } from "@/lib/agents/types";
import { loadInbox } from "@/lib/inbox/repository";
import {
  evidenceKindLabel,
  externalActionLabel,
  summarizeInbox,
  type Inbox,
  type InboxSection,
} from "@/lib/inbox/types";
import { WORKSPACE_TIMEZONE } from "@/lib/publication/types";
import { createClient } from "@/lib/supabase/server";
import { errorFields, log } from "@/lib/observability/log";
import { findWorkspace } from "@/lib/tenancy/service";

export const metadata: Metadata = { title: "Caixa de aprovação" };

type Data = { state: "no-workspace" } | { state: "error" } | { state: "ok"; inbox: Inbox };

async function load(): Promise<Data> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { state: "no-workspace" };
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return { state: "no-workspace" };
    return { state: "ok", inbox: await loadInbox(supabase, workspace.organizationId) };
  } catch (error) {
    log("error", "page.aprovacoes", errorFields(error));
    return { state: "error" };
  }
}

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  timeZone: WORKSPACE_TIMEZONE,
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const when = (value: string | null) => (value ? dateTime.format(new Date(value)) : "—");
const agentName = (agent: string) => (isAgentKind(agent) ? AGENT_LABEL[agent] : agent);

/** Rodapé comum: total maior que o mostrado, ou seção indisponível neste ambiente. */
function SectionBody<T>({
  section,
  empty,
  more,
  children,
}: {
  section: InboxSection<T>;
  empty: string;
  more: React.ReactNode;
  children: (items: T[]) => React.ReactNode;
}) {
  if (section.state === "unavailable") {
    return <p className="feedback feedback-info" role="status">Indisponível neste ambiente (migration pendente).</p>;
  }
  if (section.items.length === 0) return <div className="empty"><p>{empty}</p></div>;
  return (
    <>
      <ul className="rows">{children(section.items)}</ul>
      {section.total > section.items.length ? (
        <p className="row-meta">Mostrando {section.items.length} de {section.total}. {more}</p>
      ) : null}
    </>
  );
}

function count(section: InboxSection<unknown>): React.ReactNode {
  return section.state === "ok" ? <span className="muted">{section.total}</span> : null;
}

export default async function ApprovalsPage() {
  const data = await load();
  const inbox = data.state === "ok" ? data.inbox : null;
  const summary = inbox ? summarizeInbox(inbox) : null;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Caixa de aprovação"
        title="O que espera você"
        description="Tudo o que precisa de uma decisão humana, num lugar só. A decisão continua no módulo de origem: nada aqui aprova, publica ou gasta sozinho."
      />

      {data.state === "error" ? <p className="feedback feedback-error" role="alert">Não foi possível carregar a caixa de aprovação agora.</p> : null}
      {data.state === "no-workspace" ? (
        <div className="empty"><p className="empty-title">Workspace ainda não criado</p><p>Ele é criado no primeiro login.</p></div>
      ) : null}

      {inbox && summary ? (
        <>
          <section className="metrics" aria-label="Resumo das últimas 24 horas">
            <div className="metric">
              <span>Esperando decisão</span>
              <strong>{summary.decisions}</strong>
              <small className="metric-hint">conteúdos, evidências e ações externas</small>
            </div>
            <div className="metric">
              <span>Pedem atenção</span>
              <strong>{summary.attention}</strong>
              <small className="metric-hint">falhas e pulos nas últimas 24 h</small>
            </div>
            <div className="metric">
              <span>Agentes concluídos (24 h)</span>
              <strong>{inbox.runsLastDay ? inbox.runsLastDay.completed : "—"}</strong>
              {inbox.runsLastDay && inbox.runsLastDay.active > 0 ? <small className="metric-hint">{inbox.runsLastDay.active} em andamento</small> : null}
            </div>
            <div className="metric">
              <span>Agentes com falha (24 h)</span>
              <strong>{inbox.runsLastDay ? inbox.runsLastDay.failed : "—"}</strong>
              {inbox.runsLastDay && inbox.runsLastDay.cancelled > 0 ? <small className="metric-hint">{inbox.runsLastDay.cancelled} canceladas</small> : null}
            </div>
          </section>

          <div className="split">
            <section className="panel" aria-labelledby="conteudos-titulo">
              <SectionHeading id="conteudos-titulo" title="Conteúdos para aprovar" aside={count(inbox.content)} />
              <SectionBody section={inbox.content} empty="Nenhum rascunho esperando aprovação." more={<Link className="link" href="/studio">Abrir o Studio</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="content" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title">{item.title || "Sem título"}</p>
                      <p className="row-meta">
                        {item.product || "Produto não informado"} · v{item.version} · {when(item.updatedAt)}
                        {item.agentRunId ? <> · <Link className="link" href={`/agentes/${item.agentRunId}`}>execução do agente</Link></> : null}
                      </p>
                    </div>
                    {item.fromAgent ? <Badge tone="neutral">Agente</Badge> : null}
                    <Badge tone="warn">{item.reapproval ? "Editado após aprovação" : "Rascunho"}</Badge>
                  </li>
                ))}
              </SectionBody>
              <p className="row-meta"><Link className="link" href="/studio">Revisar e aprovar no Studio</Link>: a aprovação vale para a versão exata (hash).</p>
            </section>

            <section className="panel" aria-labelledby="evidencias-titulo">
              <SectionHeading id="evidencias-titulo" title="Evidências para verificar" aside={count(inbox.evidence)} />
              <SectionBody section={inbox.evidence} empty="Nenhuma evidência pendente de verificação." more={<Link className="link" href="/produtos">Ver produtos</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="products" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title"><Link className="link" href={`/produtos/${item.productId}`}>{item.productName || "Produto"}</Link></p>
                      <p className="row-meta">{evidenceKindLabel(item.kind)} · {item.claim} · {when(item.createdAt)}</p>
                    </div>
                    <Badge tone="warn">Pendente</Badge>
                  </li>
                ))}
              </SectionBody>
            </section>
          </div>

          <div className="split">
            <section className="panel" aria-labelledby="acoes-titulo">
              <SectionHeading id="acoes-titulo" title="Ações externas" aside={count(inbox.externalActions)} />
              <SectionBody section={inbox.externalActions} empty="Nenhuma ação em rede social esperando aprovação." more={<Link className="link" href="/admin#acoes-externas-titulo">Abrir Ações Externas</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="security" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title">{externalActionLabel(item.action)}</p>
                      <p className="row-meta">Pedido em {when(item.requestedAt)} · <Link className="link" href="/admin#acoes-externas-titulo">revisar em Administração</Link></p>
                    </div>
                    <Badge tone="warn">Aguardando</Badge>
                  </li>
                ))}
              </SectionBody>
            </section>

            <section className="panel" aria-labelledby="publicacoes-falha-titulo">
              <SectionHeading id="publicacoes-falha-titulo" title="Publicações que falharam no teste" aside={count(inbox.publicationFailures)} />
              <SectionBody section={inbox.publicationFailures} empty="Nenhuma publicação reprovada no dry-run." more={<Link className="link" href="/calendario">Abrir o calendário</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="clock" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title">{item.title || "Conteúdo"}</p>
                      <p className="row-meta">{item.channel} · agendada para {when(item.scheduledFor)} · <Link className="link" href="/calendario">ver checagens</Link></p>
                    </div>
                    <Badge tone="danger">Reprovada</Badge>
                  </li>
                ))}
              </SectionBody>
            </section>
          </div>

          <div className="split">
            <section className="panel" aria-labelledby="falhas-titulo">
              <SectionHeading id="falhas-titulo" title="Agentes com falha (24 h)" aside={count(inbox.runFailures)} />
              <SectionBody section={inbox.runFailures} empty="Nenhuma execução falhou nas últimas 24 horas." more={<Link className="link" href="/agentes">Ver execuções</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="agents" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title"><Link className="link" href={`/agentes/${item.id}`}>{agentName(item.agent)}</Link></p>
                      <p className="row-meta">{failureReason(item.errorCode) ?? "Falhou"} · {when(item.finishedAt)}</p>
                    </div>
                    <Badge tone="danger">Falhou</Badge>
                  </li>
                ))}
              </SectionBody>
            </section>

            <section className="panel" aria-labelledby="pulos-titulo">
              <SectionHeading id="pulos-titulo" title="Missões puladas (24 h)" aside={count(inbox.missionSkips)} />
              <SectionBody section={inbox.missionSkips} empty="Nenhuma missão foi pulada nas últimas 24 horas." more={<Link className="link" href="/agentes">Ver missões</Link>}>
                {(items) => items.map((item) => (
                  <li className="row" key={item.id}>
                    <span className="row-icon"><Icon name="agents" size={16} /></span>
                    <div className="row-main">
                      <p className="row-title"><Link className="link" href="/agentes">{item.name}</Link></p>
                      <p className="row-meta">{missionSkipReason(item.reason)} · {when(item.skippedAt)}</p>
                    </div>
                    <Badge tone="warn">Pulada</Badge>
                  </li>
                ))}
              </SectionBody>
            </section>
          </div>

          {summary.unavailable > 0 ? (
            <p className="row-meta">{summary.unavailable} seção(ões) indisponível(is) neste ambiente.</p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
