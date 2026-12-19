import { NextResponse } from "next/server";
import { getPublicSupportMeta } from "@/lib/support/repository";
import { log } from "@/lib/observability/log";

export async function GET() {
  try {
    const meta = await getPublicSupportMeta();
    return NextResponse.json({
      inBusinessHours: meta.inBusinessHours,
      outOfHoursMessage: meta.settings.out_of_hours_message,
      firstResponseTargetBusinessDays: meta.settings.first_response_target_business_days,
      standardResponseEstimateBusinessDays: meta.settings.standard_response_estimate_business_days,
      timezone: meta.settings.timezone,
      categories: meta.categories,
      articles: meta.articles,
    });
  } catch (err) {
    log("error", "api.store.support.meta", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Não foi possível carregar os dados da central de suporte." }, { status: 500 });
  }
}

