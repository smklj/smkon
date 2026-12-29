import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { consentSnapshot, requestConsent } from "@/lib/analytics/consent";
import { getStoreSettings } from "@/lib/store/repository";
import { storeBaseMetadata } from "@/lib/store/seo-metadata";
import { CartProvider } from "@/lib/store/cart-context";
import { WishlistProvider } from "@/lib/store/wishlist-context";
import { PaymentTermsProvider } from "@/lib/store/pricing-context";
import { StoreHeader } from "@/components/store/StoreHeader";
import { StoreFooter } from "@/components/store/StoreFooter";
import { CartDrawer } from "@/components/store/CartDrawer";
import { CartToast } from "@/components/store/CartToast";
import { WishlistToast } from "@/components/store/WishlistToast";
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

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getStoreSettings();
  return storeBaseMetadata(settings.store_name);
}

export default async function LojaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [settings, requestHeaders] = await Promise.all([getStoreSettings(), headers()]);
  // Banner de cookies já no HTML para quem não escolheu (L6: deixava de ser o LCP tardio da home).
  const consent = consentSnapshot(
    requestConsent({
      cookieHeader: requestHeaders.get("cookie"),
      secGpc: requestHeaders.get("sec-gpc"),
      now: new Date(),
    }),
  );

  return (
    <PaymentTermsProvider terms={settings.payment_terms}>
      <CartProvider freeShippingMinCents={settings.free_shipping_min_cents}>
        <WishlistProvider>
          <StoreShell
            settings={settings}
            header={
              <Suspense fallback={<header className="store-header" aria-hidden="true" />}>
                <StoreHeader settings={settings} />
              </Suspense>
            }
            overlays={
              <Suspense fallback={null}>
                <CartDrawer />
                <CartToast />
                <WishlistToast />
                <WishlistDrawer />
                <StoreSupportBot storeName={settings.store_name} />
                <AttributionCapture />
                <CookieConsent serverSnapshot={consent} />
              </Suspense>
            }
            footer={<StoreFooter settings={settings} />}
          >
            {children}
          </StoreShell>
        </WishlistProvider>
      </CartProvider>
    </PaymentTermsProvider>
  );
}
