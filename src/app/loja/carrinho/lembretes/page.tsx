import type { Metadata } from "next";
import { CartRecoveryOptOut } from "@/components/store/CartRecoveryOptOut";
import { PRIVATE_PAGE_ROBOTS } from "@/lib/store/seo-metadata";

// L7 — "Não quero mais lembretes". Abrir não age; o botão registra a saída.
export const metadata: Metadata = {
  title: "Lembretes de sacola",
  robots: PRIVATE_PAGE_ROBOTS,
  referrer: "no-referrer",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LembretesSacolaPage({ searchParams }: Props) {
  const raw = (await searchParams).t;
  const token = typeof raw === "string" && raw.length <= 120 ? raw : null;
  return (
    <div className="cart-page recovery-page">
      <CartRecoveryOptOut token={token} />
    </div>
  );
}
