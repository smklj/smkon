import { NextResponse, type NextRequest } from "next/server";
import { getStoreSettings, listStoreProducts } from "@/lib/store/repository";
import { getClientIp, safeOrderCode } from "@/lib/security/store-security";
import { consumeStoreRateLimit } from "@/lib/security/store-rate-limit";
import { getPublicSupportMeta } from "@/lib/support/repository";
import { normalizeProtocol } from "@/lib/support/validation";
import { createServiceClient } from "@/lib/supabase/service";

type SupportRequestBody = {
  message?: string;
};

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function buildRuleBasedReply(
  text: string,
  opts: {
    storeName: string;
    whatsapp: string | null;
    email: string | null;
    inBusinessHours: boolean;
    outOfHoursMessage: string;
    productMatches: Array<{ name: string; price_cents: number; fulfillment_mode: string; slug: string }>;
  },
): { reply: string; suggestions: string[]; links?: Array<{ label: string; href: string }> } {
  const q = text.toLowerCase();

  if (q.includes("orçamento") || q.includes("orcamento") || q.includes("site") || q.includes("api") || q.includes("desenvolv") || q.includes("program") || q.includes("bot")) {
    return {
      reply:
        "A SMKON Engineering desenvolve sites, lojas virtuais, APIs, sistemas SaaS e bots sob medida! Você pode calcular o investimento, prazo e escopo técnico na hora pelo nosso Simulador Automático de Orçamentos.",
      suggestions: ["Como funciona a entrega digital?", "Falar com atendimento humano"],
      links: [{ label: "Simular Orçamento de Software", href: "/loja/orcamentos" }],
    };
  }

  if (q.includes("digital") || q.includes("infoproduto") || q.includes("ebook") || q.includes("sistema") || q.includes("planilha")) {
    return {
      reply:
        "Nossos infoprodutos, planilhas e sistemas digitais têm liberação automática assim que o pagamento (PIX ou cartão) é confirmado. O link seguro e as instruções aparecem na página do seu pedido e também podem ser acessados a qualquer momento pelo código SMK.",
      suggestions: ["Ver infoprodutos", "Formas de pagamento", "Falar com suporte"],
      links: [{ label: "Explorar Infoprodutos & Digitais", href: "/loja/produtos?tipo=digital" }],
    };
  }

  if (q.includes("shopee") || q.includes("afiliado") || q.includes("achado")) {
    return {
      reply:
        "Os itens da seção Achados da Shopee são produtos selecionados pela SMKON com link de afiliado (podemos receber comissão pela indicação). Ao clicar em 'Ver na Shopee', você finaliza a compra diretamente no site ou app da Shopee, onde valem o preço, entrega e garantia do anúncio.",
      suggestions: ["Ver achados Shopee", "Produtos próprios SMKON"],
      links: [{ label: "Ver Achados da Shopee", href: "/loja/produtos?tipo=afiliado" }],
    };
  }

  if (q.includes("frete") || q.includes("envio") || q.includes("prazo") || q.includes("entrega") || q.includes("correio")) {
    return {
      reply:
        "Para produtos físicos próprios, você pode calcular o frete e o prazo exato informando seu CEP no carrinho ou no checkout (integramos com Correios e transportadoras via Melhor Envio). Já os infoprodutos digitais têm frete grátis e entrega imediata!",
      suggestions: ["Ir para o carrinho", "Rastrear meu pedido"],
      links: [{ label: "Abrir Carrinho", href: "/loja/carrinho" }],
    };
  }

  if (q.includes("pix") || q.includes("pagamento") || q.includes("cart") || q.includes("parcel") || q.includes("boleto")) {
    return {
      reply:
        "Aceitamos PIX (QR Code e Copia e Cola com aprovação rápida), Cartão de Crédito e Boleto Bancário processados pelo Mercado Pago. Assim que o pagamento é confirmado, seu pedido avança automaticamente.",
      suggestions: ["Como funciona a entrega digital?", "Prazo e frete"],
    };
  }

  if (q.includes("rastrear") || q.includes("rastreio") || q.includes("pedido") || q.includes("acompanhar")) {
    return {
      reply:
        "Para acompanhar um pedido ou acessar seus downloads digitais, basta me enviar aqui o código do seu pedido (ex: SMK-A1B2C3D4) ou consultar todos os seus pedidos pelo e-mail na Central de Rastreamento.",
      suggestions: ["Formas de pagamento", "Falar com atendimento humano"],
      links: [{ label: "Acompanhar pedido", href: "/loja/rastrear" }],
    };
  }

  if (q.includes("humano") || q.includes("whatsapp") || q.includes("atendente") || q.includes("suporte") || q.includes("ajuda") || q.includes("ticket") || q.includes("protocolo")) {
    const contactParts = [];
    if (opts.whatsapp) contactParts.push(`WhatsApp: ${opts.whatsapp}`);
    if (opts.email) contactParts.push(`E-mail: ${opts.email}`);
    const contactText = contactParts.length > 0 ? ` (${contactParts.join(" · ")})` : "";
    const hoursNotice = opts.inBusinessHours
      ? "Nossa equipe humana está em horário de expediente agora."
      : opts.outOfHoursMessage;

    return {
      reply: `Você pode abrir um ticket com protocolo único na Central de Suporte da ${opts.storeName} a qualquer momento${contactText}.\n\n${hoursNotice}`,
      suggestions: ["Rastrear meu pedido", "Ver catálogo completo"],
      links: [
        { label: "Abrir ou Consultar Ticket na Central de Suporte", href: "/loja/suporte" },
      ],
    };
  }

  if (opts.productMatches.length > 0) {
    const summary = opts.productMatches
      .slice(0, 3)
      .map((p) => `• ${p.name} (${formatBRL(p.price_cents)})`)
      .join("\n");
    return {
      reply: `Encontrei estes itens no catálogo relacionados à sua dúvida:\n${summary}\n\nClique em qualquer link abaixo para ver detalhes completos.`,
      suggestions: ["Formas de pagamento", "Prazo e frete"],
      links: opts.productMatches.slice(0, 3).map((p) => ({
        label: p.name,
        href: `/loja/produtos/${p.slug}`,
      })),
    };
  }

  return {
    reply: `Olá! Sou o assistente virtual da ${opts.storeName}. Posso te ajudar com produtos físicos, infoprodutos e digitais, achados da Shopee, cálculo de frete, pagamento via PIX/cartão ou status do seu pedido (basta enviar o código SMK-...).`,
    suggestions: [
      "Como funciona a entrega digital?",
      "Prazo e frete",
      "Produtos da Shopee",
      "Rastrear meu pedido",
    ],
  };
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rate = await consumeStoreRateLimit({
      scope: "store_support_chat",
      subject: clientIp,
      maxRequests: 30,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        {
          reply: "Muitas mensagens em sequência. Aguarde alguns segundos e tente novamente.",
          suggestions: ["Ver catálogo", "Prazo e frete"],
        },
        { status: 429 },
      );
    }

    const body = (await request.json().catch(() => ({}))) as SupportRequestBody;
    const message = String(body.message || "").trim();

    if (!message || message.length > 500) {
      return NextResponse.json(
        { error: "Envie uma mensagem válida de até 500 caracteres." },
        { status: 400 },
      );
    }

    const [settings, supportMeta] = await Promise.all([getStoreSettings(), getPublicSupportMeta()]);

    // 0. Direciona consultas de protocolo SUP-... para a Central de Suporte
    const protocolMatch = message.toUpperCase().match(/\bSUP-[0-9]{6}-[A-Z0-9]{6}\b/);
    if (protocolMatch) {
      const protocol = normalizeProtocol(protocolMatch[0]);
      if (protocol) {
        return NextResponse.json({
          reply: `Para proteger seus dados, o atendimento do protocolo ${protocol} deve ser consultado na Central de Suporte informando o e-mail usado na abertura.`,
          suggestions: ["Falar com atendimento humano", "Rastrear meu pedido"],
          links: [{ label: `Acompanhar protocolo ${protocol}`, href: `/loja/suporte?protocolo=${encodeURIComponent(protocol)}` }],
        });
      }
    }

    // 1. Direciona consultas de código SMK para a central com verificação por e-mail (proteção contra IDOR/LGPD)
    const orderMatch = message.toUpperCase().match(/\bSMK-[A-Z0-9-]{4,24}\b/);
    if (orderMatch) {
      const orderCode = safeOrderCode(orderMatch[0]);
      if (orderCode) {
        return NextResponse.json({
          reply: `Para proteger seus dados pessoais e endereço de entrega, o status completo do pedido ${orderCode} deve ser consultado na Central de Rastreamento informando o e-mail usado na compra.`,
          suggestions: ["Formas de pagamento", "Prazo e frete"],
          links: [{ label: `Consultar ${orderCode} com e-mail`, href: `/loja/rastrear?codigo=${encodeURIComponent(orderCode)}` }],
        });
      }
    }

    // 2. Busca na Base de Conhecimento publicada (artigos reais de suporte) + catálogo
    const searchKeywords = message
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4)
      .slice(0, 2);

    if (searchKeywords.length > 0) {
      const supabase = createServiceClient();
      if (supabase) {
        const kw = searchKeywords[0];
        const { data: kbRows } = await (supabase.from("support_kb_articles" as never) as unknown as {
          select: (c: string) => {
            eq: (a: string, b: boolean) => {
              eq: (a: string, b: string) => {
                or: (f: string) => { limit: (n: number) => Promise<{ data: Array<{ title: string; body?: string | null; slug: string }> | null }> };
              };
            };
          };
        })
          .select("title, body, slug")
          .eq("is_published", true)
          .eq("visibility", "public")
          .or(`title.ilike.%${kw}%,body.ilike.%${kw}%`)
          .limit(2);

        if (kbRows && kbRows.length > 0) {
          const top = kbRows[0];
          const cleanBody = top.body ? top.body.replace(/\s+/g, " ").trim().slice(0, 220) : "";
          const excerpt = cleanBody ? `\n\n${cleanBody}${top.body && top.body.length > 220 ? "…" : ""}` : "";
          return NextResponse.json({
            reply: `Encontrei uma orientação oficial sobre isso: ${top.title}${excerpt}`,
            suggestions: ["Falar com atendimento humano", "Rastrear meu pedido"],
            links: kbRows.map((a) => ({ label: a.title, href: `/loja/suporte?artigo=${encodeURIComponent(a.slug)}` })),
          });
        }
      }
    }

    let productMatches: Array<{ name: string; price_cents: number; fulfillment_mode: string; slug: string }> = [];
    if (searchKeywords.length > 0) {
      const res = await listStoreProducts({ search: searchKeywords[0], limit: 3 });
      productMatches = res.products;
    }

    const response = buildRuleBasedReply(message, {
      storeName: settings.store_name,
      whatsapp: settings.support_whatsapp,
      email: settings.support_email,
      inBusinessHours: supportMeta.inBusinessHours,
      outOfHoursMessage: supportMeta.settings.out_of_hours_message,
      productMatches,
    });

    return NextResponse.json(response);
  } catch {
    return NextResponse.json(
      {
        error: "Serviço de suporte temporariamente indisponível.",
        reply: "Tive uma instabilidade momentânea, mas você pode tentar novamente ou abrir um ticket na Central de Suporte.",
        suggestions: ["Tentar novamente"],
        links: [{ label: "Abrir ticket", href: "/loja/suporte" }],
      },
      { status: 503 },
    );
  }
}
