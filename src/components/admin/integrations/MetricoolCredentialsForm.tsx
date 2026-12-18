"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "@/components/ui/Toaster";
import { validateMetricoolCredentials, type FieldErrors } from "@/lib/admin/integration-input";

/**
 * Salvar ou trocar a credencial do Metricool. O token fica num campo de senha, nunca é
 * pré-preenchido nem devolvido pelo servidor; depois de salvar, o campo é limpo.
 */
export function MetricoolCredentialsForm({ hasCredential }: { hasCredential: boolean }) {
  const router = useRouter();
  const formId = useId();
  const [open, setOpen] = useState(!hasCredential);
  const [blogId, setBlogId] = useState("");
  const [userToken, setUserToken] = useState("");
  const [touched, setTouched] = useState<{ blogId?: boolean; userToken?: boolean }>({});
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const local = validateMetricoolCredentials({ blogId, userToken });
  const localErrors: FieldErrors = local.ok ? {} : local.fieldErrors;
  const errorFor = (name: keyof FieldErrors) => serverErrors[name] ?? (touched[name] ? localErrors[name] : undefined);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setTouched({ blogId: true, userToken: true });
    setServerErrors({});
    setFormError(null);
    if (!local.ok) return;
    setSaving(true);
    try {
      const response = await fetch("/api/admin/integrations/metricool", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ blogId, userToken }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; synced?: number | null; error?: string; fieldErrors?: FieldErrors } | null;
      if (!response.ok || !data?.ok) {
        setServerErrors(data?.fieldErrors ?? {});
        setFormError(data?.error ?? "Não foi possível salvar agora. Nada foi alterado.");
        return;
      }
      setUserToken("");
      setTouched({});
      setOpen(false);
      toast(
        data.synced === null || data.synced === undefined
          ? "Credencial do Metricool salva. A sincronização das contas falhou; use “Testar conexão”."
          : `Credencial do Metricool salva · ${data.synced} ${data.synced === 1 ? "conta sincronizada" : "contas sincronizadas"}.`,
        data.synced === null || data.synced === undefined ? "info" : "ok",
      );
      router.refresh();
    } catch {
      setFormError("Sem resposta do servidor. Confira sua conexão e tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="button button-ghost" onClick={() => setOpen(true)}>
        {hasCredential ? "Trocar token" : "Conectar Metricool"}
      </button>
    );
  }

  const blogError = errorFor("blogId");
  const tokenError = errorFor("userToken");

  return (
    <form className="integration-form form-grid" onSubmit={submit} noValidate aria-describedby={formError ? `${formId}-erro` : undefined}>
      <label className="field">
        <span>ID do blog (marca)</span>
        <input
          name="blogId"
          inputMode="numeric"
          autoComplete="off"
          value={blogId}
          onChange={(event) => setBlogId(event.target.value)}
          onBlur={() => setTouched((state) => ({ ...state, blogId: true }))}
          aria-invalid={blogError ? true : undefined}
          aria-describedby={`${formId}-blog`}
          disabled={saving}
        />
        <small id={`${formId}-blog`} className={blogError ? "field-error" : undefined}>
          {blogError ?? "Na URL do Metricool: …?blogId=123456."}
        </small>
      </label>
      <label className="field">
        <span>Token de API</span>
        <input
          name="userToken"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          value={userToken}
          onChange={(event) => setUserToken(event.target.value)}
          onBlur={() => setTouched((state) => ({ ...state, userToken: true }))}
          aria-invalid={tokenError ? true : undefined}
          aria-describedby={`${formId}-token`}
          disabled={saving}
        />
        <small id={`${formId}-token`} className={tokenError ? "field-error" : undefined}>
          {tokenError ?? "Metricool → Configurações da conta → API. Fica cifrado; ninguém vê depois de salvo."}
        </small>
      </label>
      {formError ? (
        <p id={`${formId}-erro`} className="feedback feedback-error field-wide" role="alert">
          {formError}
        </p>
      ) : null}
      <div className="form-actions">
        <button type="submit" className="button button-primary" disabled={saving} aria-busy={saving}>
          {saving ? "Conferindo no Metricool…" : hasCredential ? "Trocar credencial" : "Salvar e conectar"}
        </button>
        {hasCredential ? (
          <button type="button" className="button button-ghost" onClick={() => setOpen(false)} disabled={saving}>
            Cancelar
          </button>
        ) : null}
      </div>
    </form>
  );
}
