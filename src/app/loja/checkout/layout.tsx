import type { Metadata } from "next";
import { PRIVATE_PAGE_ROBOTS } from "@/lib/store/seo-metadata";

// Página de transação/área pessoal: fora do índice (L6). O robots.txt também a bloqueia.
export const metadata: Metadata = {
  title: "Finalizar compra",
  robots: PRIVATE_PAGE_ROBOTS,
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
