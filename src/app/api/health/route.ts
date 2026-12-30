import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

/** Healthcheck público para Uptime Monitors (sem vazar segredos ou detalhes internos). */
export async function GET() {
  const startedAt = Date.now();
  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, status: "degraded", db: "unconfigured", latencyMs: Date.now() - startedAt },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const { error } = await supabase.from("store_settings").select("organization_id").limit(1);
  if (error) {
    return NextResponse.json(
      { ok: false, status: "degraded", db: "error", latencyMs: Date.now() - startedAt },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { ok: true, status: "healthy", db: "ok", latencyMs: Date.now() - startedAt, timestamp: new Date().toISOString() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
