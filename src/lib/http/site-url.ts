import { headers } from "next/headers";

const SAFE_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

/** URL pública do site: NEXT_PUBLIC_SITE_URL ou origem validada da requisição. */
export async function siteUrl(): Promise<string> {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL)?.trim().replace(/\/+$/, "");
  if (configured) return configured;

  const h = await headers();
  const rawHost = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0]?.trim() ?? "";
  const rawProto = (h.get("x-forwarded-proto") ?? "https").split(",")[0]?.trim().toLowerCase() ?? "https";
  const proto = rawProto === "http" || rawProto === "https" ? rawProto : "https";

  if (rawHost && SAFE_HOST_RE.test(rawHost) && !rawHost.includes("..")) {
    return `${proto}://${rawHost}`;
  }
  return "http://localhost:3000";
}
