import { NextResponse } from "next/server";
import { bearerMatches, cronSecret } from "@/lib/agents/worker/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { getStoreSettings } from "@/lib/store/repository";
import { sendStoreEmail, getStoreEmailStatus } from "@/lib/store/email";
import {
  buildAbandonedCartEmail,
  buildPixReminderEmail,
  buildReviewInviteEmail,
} from "@/lib/store/order-emails";
import { siteBaseUrl } from "@/lib/store/digital-delivery-service";
import { log } from "@/lib/observability/log";

export const dynamic = "force-dynamic";

/**
 * Cron de ciclo de vida e retenção da loja:
 * 1) Lembrete de PIX pendente (entre 15 e 35 min após criação, 1x por pedido)
 * 2) Recuperação de carrinho abandonado (após 2h sem virar pedido, 1x por carrinho)
 * 3) Convite de avaliação verificada (5 dias após entrega confirmada, 1x por pedido)
 *
 * Totalmente tolerante a bancos sem a migration V3 (falhas de coluna/tabela ausente são ignoradas graciosamente).
 */
async function runLifecycle(request: Request) {
  const secret = cronSecret(process.env);
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET ausente." }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  if (!getStoreEmailStatus().configured) {
    return NextResponse.json({ ok: true, skipped: "email_not_configured" });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_SECRET_KEY ausente." }, { status: 503 });
  }

  const now = Date.now();
  const baseUrl = siteBaseUrl();
  const stats = { pixReminded: 0, cartsRecovered: 0, reviewsInvited: 0 };

  // 1) Lembrete PIX (15–35 min após criação)
  try {
    const olderThan = new Date(now - 15 * 60 * 1000).toISOString();
    const newerThan = new Date(now - 35 * 60 * 1000).toISOString();
    const { data: pixOrders } = await (supabase.from("store_orders") as unknown as {
      select: (c: string) => {
        eq: (a: string, b: unknown) => {
          eq: (a: string, b: unknown) => {
            eq: (a: string, b: unknown) => {
              is: (a: string, b: null) => {
                lt: (a: string, b: string) => {
                  gt: (a: string, b: string) => { limit: (n: number) => Promise<{ data: Array<Record<string, unknown>> | null }> };
                };
              };
            };
          };
        };
      };
    })
      .select("id, organization_id, order_code, customer_name, customer_email, total_cents")
      .eq("payment_method", "pix")
      .eq("status", "pending_payment")
      .eq("payment_status", "pending")
      .is("pix_reminded_at", null)
      .lt("created_at", olderThan)
      .gt("created_at", newerThan)
      .limit(20);

    for (const o of pixOrders ?? []) {
      const settings = await getStoreSettings(String(o.organization_id)).catch(() => null);
      const sent = await sendStoreEmail({
        to: String(o.customer_email),
        ...buildPixReminderEmail({
          storeName: settings?.store_name || "SMKON Loja",
          orderCode: String(o.order_code),
          customerName: String(o.customer_name || "Cliente"),
          totalCents: Number(o.total_cents || 0),
          siteUrl: baseUrl,
        }),
      });
      if (sent.sent) {
        await supabase.from("store_orders").update({ pix_reminded_at: new Date().toISOString() } as never).eq("id", String(o.id));
        stats.pixReminded += 1;
      }
    }
  } catch (err) {
    log("warn", "cron.store_lifecycle.pix_skipped", { error: String(err) });
  }

  // 2) Recuperação de carrinho abandonado (2h–48h sem pedido)
  try {
    const olderThan = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    const newerThan = new Date(now - 48 * 60 * 60 * 1000).toISOString();
    const { data: carts } = await (supabase.from("store_abandoned_carts" as never) as unknown as {
      select: (c: string) => {
        is: (a: string, b: null) => {
          eq: (a: string, b: number) => {
            lt: (a: string, b: string) => {
              gt: (a: string, b: string) => { limit: (n: number) => Promise<{ data: Array<Record<string, unknown>> | null }> };
            };
          };
        };
      };
    })
      .select("id, organization_id, customer_email, customer_name, items, subtotal_cents")
      .is("recovered_order_id", null)
      .eq("reminder_count", 0)
      .lt("updated_at", olderThan)
      .gt("updated_at", newerThan)
      .limit(20);

    for (const c of carts ?? []) {
      const items = Array.isArray(c.items)
        ? (c.items as Array<{ name?: string; quantity?: number }>).map((i) => ({
            name: String(i.name || "Produto"),
            quantity: Number(i.quantity || 1),
          }))
        : [];
      if (items.length === 0) continue;
      const settings = await getStoreSettings(String(c.organization_id)).catch(() => null);
      const sent = await sendStoreEmail({
        to: String(c.customer_email),
        ...buildAbandonedCartEmail({
          storeName: settings?.store_name || "SMKON Loja",
          customerName: c.customer_name ? String(c.customer_name) : null,
          subtotalCents: Number(c.subtotal_cents || 0),
          items,
          siteUrl: baseUrl,
        }),
      });
      if (sent.sent) {
        await (supabase.from("store_abandoned_carts" as never) as unknown as {
          update: (v: Record<string, unknown>) => { eq: (a: string, b: string) => Promise<unknown> };
        })
          .update({ reminder_count: 1, last_reminded_at: new Date().toISOString() })
          .eq("id", String(c.id));
        stats.cartsRecovered += 1;
      }
    }
  } catch (err) {
    log("warn", "cron.store_lifecycle.carts_skipped", { error: String(err) });
  }

  // 3) Convite de avaliação pós-entrega (5 dias após atualização para delivered)
  try {
    const olderThan = new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString();
    const newerThan = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: delivered } = await (supabase.from("store_orders") as unknown as {
      select: (c: string) => {
        eq: (a: string, b: unknown) => {
          is: (a: string, b: null) => {
            lt: (a: string, b: string) => {
              gt: (a: string, b: string) => { limit: (n: number) => Promise<{ data: Array<Record<string, unknown>> | null }> };
            };
          };
        };
      };
    })
      .select("id, organization_id, order_code, customer_name, customer_email")
      .eq("status", "delivered")
      .is("review_invited_at", null)
      .lt("updated_at", olderThan)
      .gt("updated_at", newerThan)
      .limit(20);

    for (const o of delivered ?? []) {
      const settings = await getStoreSettings(String(o.organization_id)).catch(() => null);
      const sent = await sendStoreEmail({
        to: String(o.customer_email),
        ...buildReviewInviteEmail({
          storeName: settings?.store_name || "SMKON Loja",
          orderCode: String(o.order_code),
          customerName: String(o.customer_name || "Cliente"),
          siteUrl: baseUrl,
        }),
      });
      if (sent.sent) {
        await supabase.from("store_orders").update({ review_invited_at: new Date().toISOString() } as never).eq("id", String(o.id));
        stats.reviewsInvited += 1;
      }
    }
  } catch (err) {
    log("warn", "cron.store_lifecycle.reviews_skipped", { error: String(err) });
  }

  log("info", "cron.store_lifecycle.done", stats);
  return NextResponse.json({ ok: true, ...stats }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  return runLifecycle(request);
}

export async function POST(request: Request) {
  return runLifecycle(request);
}
