"use client";

import { useEffect } from "react";
import { CONSENT_CHANGE_EVENT, currentConsent } from "@/lib/analytics/browser";

type PixelConfig = {
  metaPixelId?: string | null;
  ga4MeasurementId?: string | null;
  googleAdsId?: string | null;
  tiktokPixelId?: string | null;
};

const injected = new Set<string>();

function loadExternalScript(id: string, src: string, onLoad?: () => void) {
  if (injected.has(id) || document.getElementById(id)) return;
  injected.add(id);
  const script = document.createElement("script");
  script.id = id;
  script.async = true;
  script.src = src;
  if (onLoad) script.onload = onLoad;
  document.head.appendChild(script);
}

/**
 * Pixels de marketing estritamente controlados pelo consentimento LGPD (`consent.marketing === true`).
 * Nenhum script de terceiro é baixado ou inicializado sem aceite explícito do visitante.
 */
export function MarketingPixels({
  metaPixelId,
  ga4MeasurementId,
  googleAdsId,
  tiktokPixelId,
}: PixelConfig) {
  useEffect(() => {
    const hasAny = Boolean(metaPixelId || ga4MeasurementId || googleAdsId || tiktokPixelId);
    if (!hasAny) return;

    const boot = () => {
      if (!currentConsent().marketing) return;

      const googlePrimaryId = ga4MeasurementId || googleAdsId;
      if (googlePrimaryId) {
        const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
        w.dataLayer = w.dataLayer || [];
        if (!w.gtag) {
          w.gtag = (...args: unknown[]) => {
            w.dataLayer?.push(args);
          };
        }
        w.gtag("js", new Date());
        if (ga4MeasurementId) w.gtag("config", ga4MeasurementId, { anonymize_ip: true });
        if (googleAdsId) w.gtag("config", googleAdsId);
        loadExternalScript("smkon-gtag-js", `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googlePrimaryId)}`);
      }

      if (metaPixelId) {
        type FbqFn = ((...args: unknown[]) => void) & {
          callMethod?: (...args: unknown[]) => void;
          queue?: unknown[];
          loaded?: boolean;
          version?: string;
        };
        const w = window as unknown as { fbq?: FbqFn; _fbq?: unknown };
        if (!w.fbq) {
          const fbqFn: FbqFn = (...args: unknown[]) => {
            if (fbqFn.callMethod) fbqFn.callMethod(...args);
            else fbqFn.queue?.push(args);
          };
          fbqFn.queue = [] as unknown[];
          fbqFn.loaded = true;
          fbqFn.version = "2.0";
          w.fbq = fbqFn;
          w._fbq = fbqFn;
        }
        w.fbq("init", metaPixelId);
        w.fbq("track", "PageView");
        loadExternalScript("smkon-meta-pixel", "https://connect.facebook.net/en_US/fbevents.js");
      }

      if (tiktokPixelId) {
        loadExternalScript("smkon-tiktok-pixel", `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(tiktokPixelId)}&lib=ttq`);
      }
    };

    boot();
    window.addEventListener(CONSENT_CHANGE_EVENT, boot);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, boot);
  }, [metaPixelId, ga4MeasurementId, googleAdsId, tiktokPixelId]);

  return null;
}
