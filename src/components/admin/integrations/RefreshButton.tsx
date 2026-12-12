"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** "Tentar de novo" para erros de carregamento de Server Components: refaz a renderização no servidor. */
export function RefreshButton({ label = "Tentar de novo" }: { label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="button button-secondary"
      disabled={pending}
      aria-busy={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      {pending ? "Recarregando…" : label}
    </button>
  );
}
