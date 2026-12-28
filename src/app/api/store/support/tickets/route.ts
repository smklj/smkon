import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getClientIp } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { createCustomerTicket } from "@/lib/support/repository";
import { createSupportAccessToken, supportTicketCookieName } from "@/lib/support/access-token";
import { validateCreateCustomerTicket } from "@/lib/support/validation";
import { log } from "@/lib/observability/log";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rate = await consumeStoreRateLimit({
      scope: "store_support_ticket",
      subject: ip,
      maxRequests: 8,
      windowMs: 10 * 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Muitas solicitações em sequência. Aguarde alguns instantes antes de abrir outro ticket." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = validateCreateCustomerTicket(rawBody);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 });
    }

    // Se o cliente estiver autenticado no Supabase, associa o user_id opcionalmente
    let customerUserId: string | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      customerUserId = data.user?.id ?? null;
    } catch {
      customerUserId = null;
    }

    const { ticket, deduplicated, inBusinessHours } = await createCustomerTicket(parsed.value, customerUserId);

    const token = createSupportAccessToken(ticket.protocol, ticket.customer_email);
    const response = NextResponse.json(
      {
        ticket: {
          protocol: ticket.protocol,
          subject: ticket.subject,
          status: ticket.status,
          category_slug: ticket.category_slug,
          order_code: ticket.order_code,
          created_at: ticket.created_at,
          first_response_due_at: ticket.first_response_due_at,
        },
        deduplicated,
        inBusinessHours,
      },
      { status: deduplicated ? 200 : 201 },
    );

    response.cookies.set(supportTicketCookieName(ticket.protocol), token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    return response;
  } catch (err) {
    log("error", "api.store.support.tickets.post", {
      error: err instanceof Error ? err.message : String(err),
    });
    return NextResponse.json(
      { error: "Não foi possível registrar sua solicitação agora. Tente novamente em instantes." },
      { status: 500 },
    );
  }
}

