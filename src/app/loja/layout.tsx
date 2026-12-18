import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { getStoreSettings } from "@/lib/store/repository";
import { CartProvider } from "@/lib/store/cart-context";
import { WishlistProvider } from "@/lib/store/wishlist-context";
import { PaymentTermsProvider } from "@/lib/store/pricing-context";
import { StoreHeader } from "@/components/store/StoreHeader";
import { StoreFooter } from "@/components/store/StoreFooter";
import { CartDrawer } from "@/components/store/CartDrawer";
import { CartToast } from "@/components/store/CartToast";
import { WishlistDrawer } from "@/components/store/WishlistDrawer";
import { StoreSupportBot } from "@/components/store/StoreSupportBot";
import { StoreShell } from "@/components/store/StoreShell";
import { CookieConsent } from "@/components/store/CookieConsent";
import { AttributionCapture } from "@/components/store/FunnelTracking";
import "./store.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
  colorScheme: "light",
};

export const metadata: Metadata = {
  title: "SMKON — Loja Oficial | Tecnologia, Infoprodutos & Engenharia",
  description:
    "Tecnologia, periféricos testados, achados da Shopee, infoprodutos digitais e soluções sob medida pela SMKON.",
};

export default async function LojaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await getStoreSettings();

  return (
    <PaymentTermsProvider terms={settings.payment_terms}>
      <CartProvider freeShippingMinCents={settings.free_shipping_min_cents}>
        <WishlistProvider>
          <Suspense fallback={<div style={{ minHeight: "100vh", background: "#f5f5f7" }} />}>
            <StoreShell
              settings={settings}
              header={<StoreHeader settings={settings} />}
              overlays={
                <>
                  <CartDrawer />
                  <CartToast />
                  <WishlistDrawer />
                  <StoreSupportBot storeName={settings.store_name} />
                  <AttributionCapture />
                  <CookieConsent />
                </>
              }
              footer={<StoreFooter settings={settings} />}
            >
              {children}
            </StoreShell>
          </Suspense>
        </WishlistProvider>
      </CartProvider>
    </PaymentTermsProvider>
  );
}
