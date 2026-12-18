"use client";

import { useState } from "react";
import { toast } from "@/components/ui/Toaster";
import type { ConnectionTestId } from "@/lib/integrations/center";
import type { ConnectionTestResult } from "@/lib/integrations/connection-test";

type Outcome =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: ConnectionTestResult; testedAt: string }
  | { kind: "error"; message: string };

const DETAIL_LABEL: Record<string, string> = { modo: "Modo", site: "Site", contas: "Contas" };

function describe(result: ConnectionTestResult): string {
  const details = result.details
    ? Object.entries(result.details).map(([key, value]) => `${DETAIL_LABEL[key] ?? key}: ${value}`)
    : [];
  const http = result.httpStatus && !result.ok ? `HTTP ${result.httpStatus}` : null;
  return [result.message, ...details, http, result.latencyMs ? `${result.latencyMs} ms` : null].filter(Boolean).join(" · ");
}

/** Dispara o teste real no servidor e mostra o resultado ao lado do conector (aria-live). */
export function TestConnectionButton({ testId, title }: { testId: ConnectionTestId; title: string }) {
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const running = outcome.kind === "running";

  async function run() {
    if (running) return;
    setOutcome({ kind: "running" });
    try {
      const response = await fetch("/api/admin/integrations/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: testId }),
      });
      const data = (await response.json().catch(() => null)) as (ConnectionTestResult & { testedAt?: string; error?: string }) | null;
      if (!response.ok || !data || typeof data.ok !== "boolean") {
        const message = data?.error ?? "Não foi possível executar o teste agora.";
        setOutcome({ kind: "error", message });
        toast(message, "error");
        return;
      }
      setOutcome({ kind: "done", result: data, testedAt: data.testedAt ?? new Date().toISOString() });
      const unverified = data.code === "ok_unverified";
      toast(
        data.ok && !unverified ? `${title}: conexão confirmada.` : `${title}: ${data.message}`,
        unverified ? "info" : data.ok ? "ok" : "error",
      );
    } catch {
      const message = "Sem resposta do servidor. Confira sua conexão e tente de novo.";
      setOutcome({ kind: "error", message });
      toast(message, "error");
    }
  }

  return (
    <div className="integration-test">
      <button type="button" className="button button-secondary" onClick={run} disabled={running} aria-busy={running}>
        {running ? "Testando…" : outcome.kind === "idle" ? "Testar conexão" : "Testar de novo"}
      </button>
      <p className="integration-test-result" role="status" aria-live="polite">
        {outcome.kind === "done" ? (
          <span
            className={
              outcome.result.code === "ok_unverified" ? "integration-test-warn" : outcome.result.ok ? "integration-test-ok" : "integration-test-fail"
            }
          >
            {describe(outcome.result)}
            <span className="muted">
              {" "}· {new Date(outcome.testedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          </span>
        ) : outcome.kind === "error" ? (
          <span className="integration-test-fail">{outcome.message}</span>
        ) : null}
      </p>
    </div>
  );
}
