"use client";

import { useActionState } from "react";
import { useActionFeedback } from "@/components/ui/Toaster";
import {
  archiveReferenceAction,
  createReferenceAction,
  updateReferenceAction,
  type ReferenceState,
} from "@/app/(app)/studio/referencias/actions";

export type ProductOption = { id: string; name: string };

function ProductSelect({ products, defaultValue }: { products: ProductOption[]; defaultValue?: string | null }) {
  return (
    <label className="field">
      <span>Produto ligado (opcional)</span>
      <select name="product_id" defaultValue={defaultValue ?? ""}>
        <option value="">Nenhum</option>
        {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
      </select>
    </label>
  );
}

function NotesFields({ hookText, structureNotes, notes }: { hookText?: string | null; structureNotes?: string | null; notes?: string | null }) {
  return (
    <>
      <label className="field field-wide">
        <span>Gancho (com suas palavras)</span>
        <input name="hook_text" maxLength={300} defaultValue={hookText ?? ""} placeholder="Ex.: mostra o preço nos 2 primeiros segundos e pergunta se vale a pena" />
      </label>
      <label className="field field-wide">
        <span>Estrutura</span>
        <textarea name="structure_notes" rows={2} maxLength={2000} defaultValue={structureNotes ?? ""} placeholder="Ex.: gancho com preço → teste em uso → 3 benefícios → link na bio" />
      </label>
      <label className="field field-wide">
        <span>Observações</span>
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={notes ?? ""} />
      </label>
    </>
  );
}

export function ReferenceCreateForm({ products }: { products: ProductOption[] }) {
  const [state, action, pending] = useActionState<ReferenceState, FormData>(createReferenceAction, null);
  return (
    <form action={action} className="form-grid" key={state?.ok ? state.at : 0} aria-label="Salvar referência por link">
      <label className="field field-wide">
        <span>Link do vídeo ou anúncio</span>
        <input name="url" required inputMode="url" maxLength={2048} placeholder="https://www.tiktok.com/@perfil/video/… · instagram.com/reel/… · youtube.com/shorts/… · Shopee · Mercado Livre" />
        <small>TikTok e YouTube: título e autor vêm do oEmbed oficial. Instagram, Shopee e Mercado Livre: preencha abaixo.</small>
      </label>
      <ProductSelect products={products} />
      <label className="field">
        <span>Título (se a plataforma não informar)</span>
        <input name="title" maxLength={500} />
      </label>
      <label className="field">
        <span>Autor (se a plataforma não informar)</span>
        <input name="author_name" maxLength={200} placeholder="@perfil" />
      </label>
      <NotesFields />
      {state?.error ? <p className="feedback feedback-error field-wide" role="alert">{state.error}</p> : null}
      {state?.ok ? <p className="feedback feedback-ok field-wide" role="status">{state.ok}</p> : null}
      <div className="form-actions">
        <button type="submit" className="button button-primary" disabled={pending} aria-busy={pending}>{pending ? "Salvando…" : "Salvar referência"}</button>
        <span className="muted">O vídeo não é baixado. A referência serve para produto, gancho e estrutura; a peça final usa mídia própria ou licenciada.</span>
      </div>
    </form>
  );
}

export function ReferenceEditForm({
  referenceId,
  label,
  products,
  productId,
  hookText,
  structureNotes,
  notes,
}: {
  referenceId: string;
  label: string;
  products: ProductOption[];
  productId: string | null;
  hookText: string | null;
  structureNotes: string | null;
  notes: string | null;
}) {
  const [state, action, pending] = useActionState<ReferenceState, FormData>(updateReferenceAction, null);
  // Produto ligado fora da lista (arquivado ou além dos 100 primeiros) continua como opção,
  // senão salvar só as notas desligaria o produto sem aviso.
  const options = productId && !products.some((product) => product.id === productId)
    ? [{ id: productId, name: "Produto ligado atual (fora da lista)" }, ...products]
    : products;
  return (
    <details className="stack-top">
      <summary className="link">Editar notas</summary>
      <form action={action} className="form-grid stack-top" aria-label={`Notas de ${label}`}>
        <input type="hidden" name="reference_id" value={referenceId} />
        <ProductSelect products={options} defaultValue={productId} />
        <NotesFields hookText={hookText} structureNotes={structureNotes} notes={notes} />
        {state?.error ? <p className="feedback feedback-error field-wide" role="alert">{state.error}</p> : null}
        {state?.ok ? <p className="feedback feedback-ok field-wide" role="status">{state.ok}</p> : null}
        <div className="form-actions">
          <button type="submit" className="button button-secondary" disabled={pending} aria-busy={pending}>{pending ? "Salvando…" : "Salvar notas"}</button>
          <span className="muted">Link, título e autor não mudam. Para trocar, arquive e salve de novo.</span>
        </div>
      </form>
    </details>
  );
}

export function ArchiveReference({ referenceId, label }: { referenceId: string; label: string }) {
  const [state, action, pending] = useActionState<ReferenceState, FormData>(archiveReferenceAction, null);
  const feedbackRef = useActionFeedback(state);
  return (
    <form ref={feedbackRef} action={action} className="inline-form">
      <input type="hidden" name="reference_id" value={referenceId} />
      <button type="submit" className="link" disabled={pending} aria-busy={pending} aria-label={`Arquivar ${label}`}>Arquivar</button>
      {state?.error ? <span className="feedback feedback-error" role="alert">{state.error}</span> : null}
    </form>
  );
}
