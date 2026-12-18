import type { Metadata } from "next";
import { CartRecoveryRestore } from "@/components/store/CartRecoveryRestore";
import { PRIVATE_PAGE_ROBOTS } from "@/lib/store/seo-metadata";

// L7 — destino do botão "Voltar para a sacola" do lembrete. Página pessoal: fora do índice.
export const metadata: Metadata = {
  title: "Sua sacola",
  robots: PRIVATE_PAGE_ROBOTS,
  referrer: "no-referrer",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function RecuperarSacolaPage({ searchParams }: Props) {
  const raw = (await searchParams).t;
  const token = typeof raw === "string" && raw.length <= 120 ? raw : null;
  return (
    <div className="cart-page recovery-page">
      <CartRecoveryRestore token={token} />
    </div>
  );
}
