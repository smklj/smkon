import type { Metadata } from "next";
import Link from "next/link";
import { Badge, PageHeader, SectionHeading } from "@/components/ui/PageHeader";
import { Pager, pageHref } from "@/components/ui/Pager";
import { ArchiveReference, ReferenceCreateForm, ReferenceEditForm, type ProductOption } from "@/components/references/ReferenceForms";
import { errorFields, log } from "@/lib/observability/log";
import { InvalidCursorError } from "@/lib/pagination/keyset";
import { listProducts } from "@/lib/products/repository";
import { isMissingReferencesTable, listReferences } from "@/lib/references/repository";
import { HOOK_TAG_LABEL, PLATFORM_LABEL, REFERENCE_ONLY_NOTICE, type ReferenceRow } from "@/lib/references/types";
import { createClient } from "@/lib/supabase/server";
import { canEditContent, findWorkspace, type Workspace } from "@/lib/tenancy/service";

export const metadata: Metadata = { title: "Referências de criadores" };

const PATH = "/studio/referencias";

type Data =
  | { state: "no-workspace" }
  | { state: "error" }
  | { state: "pending-migration" }
  | {
      state: "ok";
      workspace: Workspace;
      references: ReferenceRow[];
      nextCursor: string | null;
      cursorReset: boolean;
      products: ProductOption[];
    };

async function load(cursor: string | null): Promise<Data> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { state: "no-workspace" };
    const workspace = await findWorkspace(supabase, user.id);
    if (!workspace) return { state: "no-workspace" };
    let cursorReset = false;
    const [pageResult, products] = await Promise.all([
      listReferences(supabase, workspace.organizationId, { cursor }).catch(async (error) => {
        if (isMissingReferencesTable(error)) return "pending-migration" as const;
        if (!(error instanceof InvalidCursorError)) throw error;
        cursorReset = true;
        return listReferences(supabase, workspace.organizationId);
      }),
      listProducts(supabase, workspace.organizationId, { pageSize: 100 }),
    ]);
    if (pageResult === "pending-migration") return { state: "pending-migration" };
    return {
      state: "ok",
      workspace,
      references: pageResult.items,
      nextCursor: pageResult.nextCursor,
      cursorReset,
      products: products.items.map((product) => ({ id: product.id, name: product.name })),
    };
  } catch (error) {
    log("error", "page.studio.referencias", errorFields(error));
    return { state: "error" };
  }
}

const DATE_BR = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" });

/** Data no fuso do workspace (o banco devolve timestamptz em UTC). */
function formatDate(value: string): string {
  return DATE_BR.format(new Date(value));
}

function referenceLabel(reference: ReferenceRow): string {
  return reference.title ?? `${PLATFORM_LABEL[reference.platform]} ${reference.external_id ?? ""}`.trim();
}

export default async function ReferencesPage({ searchParams }: { searchParams: Promise<{ cursor?: string }> }) {
  const params = await searchParams;
  const cursor = typeof params.cursor === "string" ? params.cursor : null;
  const data = await load(cursor);
  const canEdit = data.state === "ok" && canEditContent(data.workspace.role);
  const productName = new Map(data.state === "ok" ? data.products.map((product) => [product.id, product.name]) : []);

  return (
    <div className="page">
      <PageHeader
        eyebrow="03 · Content Studio · Fábrica de Reels"
        title="Referências de criadores"
        description="Links de outros criadores servem só de referência: produto, gancho e estrutura. O vídeo de terceiros não é baixado nem usado; a peça final usa mídia própria ou licenciada."
        actions={<Link className="link" href="/studio">Voltar ao Studio</Link>}
      />

      {data.state === "error" ? <p className="feedback feedback-error" role="alert">Não foi possível carregar as referências agora.</p> : null}
      {data.state === "pending-migration" ? (
        <p className="feedback feedback-info" role="status">
          As referências ainda não estão disponíveis neste ambiente: falta aplicar a migration da Fábrica de Reels (R1).
        </p>
      ) : null}

      {canEdit && data.state === "ok" ? (
        <section className="panel" aria-labelledby="nova-referencia-titulo">
          <SectionHeading id="nova-referencia-titulo" title="Salvar referência por link" />
          <ReferenceCreateForm products={data.products} />
        </section>
      ) : null}

      <section className="panel" aria-labelledby="referencias-titulo">
        <SectionHeading id="referencias-titulo" title="Referências salvas" />
        {data.state === "ok" && data.cursorReset ? (
          <p className="feedback feedback-info" role="status">O link de paginação expirou. Mostrando a primeira página.</p>
        ) : null}
        {data.state === "no-workspace" ? (
          <div className="empty"><p className="empty-title">Workspace ainda não criado</p><p>Ele é criado no primeiro login.</p></div>
        ) : data.state === "ok" && data.references.length === 0 && !cursor ? (
          <div className="empty"><p className="empty-title">Nenhuma referência</p><p>Cole o link de um vídeo que performou bem para guardar o gancho e a estrutura.</p></div>
        ) : data.state === "ok" ? (
          <ul className="rows">
            {data.references.map((reference) => {
              const label = referenceLabel(reference);
              return (
                <li className="row row-top" key={reference.id}>
                  <div className="row-main">
                    <p className="row-title">{label}</p>
                    <p className="row-meta">
                      {PLATFORM_LABEL[reference.platform]}
                      {reference.author_name ? (
                        <> · {reference.author_url
                          ? <a className="link" href={reference.author_url} target="_blank" rel="noopener noreferrer nofollow">{reference.author_name}</a>
                          : reference.author_name}</>
                      ) : null}
                      {" · "}{reference.metadata_source === "oembed" ? "dados do oEmbed oficial" : "dados digitados"}
                      {" · "}salva em {formatDate(reference.created_at)}
                      {" · "}<a className="link" href={reference.url} target="_blank" rel="noopener noreferrer nofollow">Abrir na plataforma</a>
                    </p>
                    {reference.product_id ? <p className="row-meta">Produto: {productName.get(reference.product_id) ?? "produto fora da lista"}</p> : null}
                    {reference.hook_tags.length ? (
                      <p className="row-meta">Padrões de gancho: {reference.hook_tags.map((tag) => HOOK_TAG_LABEL[tag]).join(", ")}</p>
                    ) : null}
                    {reference.hook_text || reference.structure_notes || reference.notes ? (
                      <ul className="reasons">
                        {reference.hook_text ? <li>Gancho: {reference.hook_text}</li> : null}
                        {reference.structure_notes ? <li>Estrutura: {reference.structure_notes}</li> : null}
                        {reference.notes ? <li>Observações: {reference.notes}</li> : null}
                      </ul>
                    ) : null}
                    {canEdit ? (
                      <ReferenceEditForm
                        referenceId={reference.id}
                        label={label}
                        products={data.products}
                        productId={reference.product_id}
                        hookText={reference.hook_text}
                        structureNotes={reference.structure_notes}
                        notes={reference.notes}
                      />
                    ) : null}
                  </div>
                  <div className="evidence-review">
                    <Badge tone="warn">{REFERENCE_ONLY_NOTICE}</Badge>
                    {canEdit ? <ArchiveReference referenceId={reference.id} label={label} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
        {data.state === "ok" ? (
          <Pager
            shown={data.references.length}
            nextHref={data.nextCursor ? pageHref(PATH, { cursor: data.nextCursor }) : null}
            firstHref={cursor && !data.cursorReset ? pageHref(PATH, {}) : null}
          />
        ) : null}
      </section>
    </div>
  );
}
