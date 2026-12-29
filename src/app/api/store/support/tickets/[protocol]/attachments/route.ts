import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { createServiceClient } from "@/lib/supabase/service";
import { checkStoreRateLimit, getClientIp } from "@/lib/security/store-security";
import { supportTicketCookieName, verifySupportAccessToken } from "@/lib/support/access-token";
import { recordSupportEvent, resolveStoreOrganizationId, type AnySupabase } from "@/lib/support/repository";
import { normalizeProtocol, validateAttachmentUpload } from "@/lib/support/validation";
import type { SupportTicket } from "@/lib/support/types";
import { log } from "@/lib/observability/log";

type RouteContext = { params: Promise<{ protocol: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const ip = getClientIp(request);
    const rate = checkStoreRateLimit(`support:attachment:${ip}`, 10, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Limite de envios atingido. Aguarde alguns minutos." }, { status: 429 });
    }

    const { protocol: rawProtocol } = await context.params;
    const protocol = normalizeProtocol(rawProtocol);
    if (!protocol) return NextResponse.json({ error: "Protocolo inválido." }, { status: 400 });

    const service = createServiceClient();
    if (!service) return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });
    const db = service as AnySupabase;

    const orgId = await resolveStoreOrganizationId(db);
    if (!orgId) return NextResponse.json({ error: "Workspace não encontrado." }, { status: 404 });

    const { data: ticketRow } = await db
      .from("support_tickets")
      .select("*")
      .eq("organization_id", orgId)
      .eq("protocol", protocol)
      .maybeSingle();

    const cookieToken = request.cookies.get(supportTicketCookieName(protocol))?.value;
    const ticket = ticketRow as SupportTicket | null;
    if (!ticket || !verifySupportAccessToken(cookieToken, protocol, ticket.customer_email)) {
      return NextResponse.json({ error: "Protocolo não encontrado ou sessão expirada." }, { status: 404 });
    }

    if (ticket.status === "closed") {
      return NextResponse.json(
        { error: "Este atendimento já foi encerrado e não aceita novos anexos." },
        { status: 409 },
      );
    }

    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Selecione um arquivo para envio." }, { status: 400 });
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    const validated = validateAttachmentUpload(file.name, file.type, buffer);
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const uniqueName = `${Date.now()}-${randomBytes(4).toString("hex")}-${validated.value.safeFileName}`;
    const storagePath = `${orgId}/${ticket.id}/${uniqueName}`;

    const { error: uploadError } = await db.storage
      .from("support-attachments")
      .upload(storagePath, buffer, {
        contentType: validated.value.mimeType,
        upsert: false,
      });

    if (uploadError) {
      log("error", "support.attachment.upload_failed", { error: uploadError.message });
      return NextResponse.json({ error: "Não foi possível armazenar o anexo no momento." }, { status: 500 });
    }

    const { data: att, error: insertError } = await db
      .from("support_ticket_attachments")
      .insert({
        organization_id: orgId,
        ticket_id: ticket.id,
        storage_path: storagePath,
        file_name: validated.value.safeFileName,
        mime_type: validated.value.mimeType,
        size_bytes: validated.value.sizeBytes,
        uploaded_by_type: "customer",
      })
      .select("id,file_name,mime_type,size_bytes,created_at")
      .single();

    if (insertError) throw insertError;

    await recordSupportEvent(db, {
      organization_id: orgId,
      ticket_id: ticket.id,
      event_type: "attachment_added",
      actor_type: "customer",
      actor_name: ticket.customer_name,
      payload: {
        file_name: validated.value.safeFileName,
        mime_type: validated.value.mimeType,
        size_bytes: validated.value.sizeBytes,
      },
    });

    return NextResponse.json({ attachment: att }, { status: 201 });
  } catch (err) {
    log("error", "api.store.support.attachment", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "Falha ao processar o anexo." }, { status: 500 });
  }
}

