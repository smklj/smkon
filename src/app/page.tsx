import type { Metadata, Viewport } from "next";
import { getStoreSettings } from "@/lib/store/repository";
import { storeHomeTitle } from "@/lib/store/seo";
import { storeBaseMetadata } from "@/lib/store/seo-metadata";
import LojaLayout from "./loja/layout";
import LojaHomePage from "./loja/page";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
  colorScheme: "light",
};

// A home da loja ocupa "/" sem passar pelo segmento /loja: os metadados da loja precisam vir
// daqui, senão valeria o `noindex` do layout raiz (L6).
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getStoreSettings();
  return {
    ...storeBaseMetadata(settings.store_name),
    title: { absolute: storeHomeTitle(settings.store_name) },
    alternates: { canonical: "/" },
  };
}

export default async function RootStorePage() {
  return (
    <LojaLayout>
      <LojaHomePage />
    </LojaLayout>
  );
}
