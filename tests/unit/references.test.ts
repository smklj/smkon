import { test } from "node:test";
import assert from "node:assert/strict";
import { ValidationError } from "../../src/lib/http/errors.ts";
import { buildReferenceRow } from "../../src/lib/references/build.ts";
import { detectHookTags, normalizeText } from "../../src/lib/references/hooks.ts";
import { fetchOEmbed, oembedEndpoint, parseOEmbedPayload, type FetchLike } from "../../src/lib/references/oembed.ts";
import { parseReferenceUrl } from "../../src/lib/references/platform.ts";
import { parseReferenceCreate, parseReferenceId, parseReferenceUpdate } from "../../src/lib/references/schema.ts";
import { HOOK_TAGS, HOOK_TAG_LABEL, PLATFORM_LABEL, REFERENCE_PLATFORMS } from "../../src/lib/references/types.ts";

const PRODUCT = "11111111-2222-4333-8444-555555555555";

// ---------------------------------------------------------------------------
// Link: plataforma, forma canônica e identificador
// ---------------------------------------------------------------------------

test("TikTok: vídeo vira link canônico sem rastreadores, com id e oEmbed", () => {
  const parsed = parseReferenceUrl("https://www.tiktok.com/@loja.smk/video/7301234567890123456?is_from_webapp=1&sender_device=pc#x");
  assert.deepEqual(parsed, {
    url: "https://www.tiktok.com/@loja.smk/video/7301234567890123456",
    platform: "tiktok",
    externalId: "7301234567890123456",
    oembed: true,
    authorHandle: "loja.smk",
  });
  assert.equal(parseReferenceUrl("m.tiktok.com/@loja/video/7301234567890123456").url, "https://www.tiktok.com/@loja/video/7301234567890123456");
});

test("TikTok: link curto é aceito sem oEmbed (não seguimos redirecionamento)", () => {
  assert.deepEqual(parseReferenceUrl("https://vm.tiktok.com/ZMabc123/"), {
    url: "https://vm.tiktok.com/ZMabc123/",
    platform: "tiktok",
    externalId: null,
    oembed: false,
    authorHandle: null,
  });
  assert.equal(parseReferenceUrl("https://www.tiktok.com/t/ZTabc123").url, "https://www.tiktok.com/t/ZTabc123/");
  assert.equal(parseReferenceUrl("https://www.tiktok.com/@loja/photo/7301234567890123456").oembed, false);
});

test("TikTok: perfil ou página sem vídeo é recusado", () => {
  assert.throws(() => parseReferenceUrl("https://www.tiktok.com/@loja"), /vídeo do TikTok/);
  assert.throws(() => parseReferenceUrl("https://www.tiktok.com/"), ValidationError);
});

test("Instagram: Reel, post e reels/ viram o mesmo formato, sem igsh", () => {
  const reel = parseReferenceUrl("https://www.instagram.com/reels/C1aB2c3D4e5/?igsh=abc123&utm_source=ig_web");
  assert.deepEqual(reel, { url: "https://www.instagram.com/reel/C1aB2c3D4e5/", platform: "instagram", externalId: "C1aB2c3D4e5", oembed: false, authorHandle: null });
  assert.equal(parseReferenceUrl("instagram.com/p/C1aB2c3D4e5").url, "https://www.instagram.com/p/C1aB2c3D4e5/");
  const withProfile = parseReferenceUrl("https://www.instagram.com/loja.smk/reel/C1aB2c3D4e5/");
  assert.equal(withProfile.url, "https://www.instagram.com/reel/C1aB2c3D4e5/");
  assert.equal(withProfile.authorHandle, "loja.smk");
  assert.throws(() => parseReferenceUrl("https://www.instagram.com/loja.smk/"), /Reel ou post/);
});

test("YouTube: Shorts, watch e youtu.be com id de 11 caracteres; si removido", () => {
  assert.deepEqual(parseReferenceUrl("https://youtube.com/shorts/dQw4w9WgXcQ?si=abcdef"), {
    url: "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    platform: "youtube",
    externalId: "dQw4w9WgXcQ",
    oembed: true,
    authorHandle: null,
  });
  assert.equal(parseReferenceUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=10s").url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(parseReferenceUrl("https://youtu.be/dQw4w9WgXcQ?si=x").url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.throws(() => parseReferenceUrl("https://www.youtube.com/@canal"), /Short ou vídeo/);
  assert.throws(() => parseReferenceUrl("https://www.youtube.com/watch?v=curto"), ValidationError);
});

test("Shopee e Mercado Livre: produto com id, sem query; link curto aceito", () => {
  assert.deepEqual(parseReferenceUrl("https://shopee.com.br/Fone-Bluetooth-i.123456.7890123?sp_atk=abc&xptdk=1"), {
    url: "https://shopee.com.br/Fone-Bluetooth-i.123456.7890123",
    platform: "shopee",
    externalId: "123456.7890123",
    oembed: false,
    authorHandle: null,
  });
  assert.equal(parseReferenceUrl("https://shp.ee/abc123").url, "https://shp.ee/abc123");
  assert.deepEqual(parseReferenceUrl("https://produto.mercadolivre.com.br/MLB-1234567890-fone-bluetooth-_JM?matt_tool=1#reco"), {
    url: "https://produto.mercadolivre.com.br/MLB-1234567890-fone-bluetooth-_JM",
    platform: "mercado_livre",
    externalId: "MLB1234567890",
    oembed: false,
    authorHandle: null,
  });
  assert.equal(parseReferenceUrl("https://www.mercadolivre.com.br/fone/p/MLB98765432").externalId, "MLB98765432");
  assert.throws(() => parseReferenceUrl("https://shopee.com.br/"), /produto ou vídeo da Shopee/);
});

test("hosts fora da lista, parecidos ou com credenciais são recusados", () => {
  for (const url of [
    "https://tiktok.com.evil.example/@x/video/12345678901",
    "https://eviltiktok.com/@x/video/12345678901",
    "https://kwai.com/video/1",
    "https://user:pass@www.tiktok.com/@x/video/12345678901",
    "https://www.tiktok.com:8443/@x/video/12345678901",
    "javascript:alert(1)",
    "ftp://www.tiktok.com/@x/video/12345678901",
    "",
    "https://www.tiktok.com/@x/video/1 2",
  ]) {
    assert.throws(() => parseReferenceUrl(url), ValidationError, url);
  }
  assert.throws(() => parseReferenceUrl(`https://shopee.com.br/${"a".repeat(2100)}`), ValidationError);
});

test("http é promovido a https", () => {
  assert.equal(parseReferenceUrl("http://www.youtube.com/shorts/dQw4w9WgXcQ").url, "https://www.youtube.com/shorts/dQw4w9WgXcQ");
});

test("todo link canônico passa pela mesma regra de host do banco", () => {
  // Espelho da constraint creator_references_host_matches_platform.
  const db: Record<string, RegExp> = {
    tiktok: /^https:\/\/((www|m|vm|vt)\.)?tiktok\.com\//,
    instagram: /^https:\/\/(www\.)?instagram\.com\//,
    youtube: /^https:\/\/(www\.youtube\.com|youtu\.be)\//,
    shopee: /^https:\/\/(([a-z0-9-]+\.)*shopee\.com\.br|shp\.ee)\//,
    mercado_livre: /^https:\/\/(([a-z0-9-]+\.)*mercadolivre\.com\.br|mercadolivre\.com)\//,
  };
  for (const url of [
    "https://vt.tiktok.com/ZSabc123/",
    "https://www.tiktok.com/@a/video/12345678901",
    "https://www.instagram.com/tv/C1aB2c3D4e5/",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://s.shopee.com.br/abc",
    "https://shp.ee/xyz",
    "https://mercadolivre.com/sec/1abc23",
    "https://lista.mercadolivre.com.br/fone",
  ]) {
    const parsed = parseReferenceUrl(url);
    assert.match(parsed.url, db[parsed.platform], url);
  }
});

// ---------------------------------------------------------------------------
// Padrões de gancho (regras)
// ---------------------------------------------------------------------------

test("normalizeText tira acentos e espaços repetidos", () => {
  assert.equal(normalizeText("  Promoção   ÚLTIMAS  unidades "), "promocao ultimas unidades");
});

test("detectHookTags reconhece os padrões e mantém a ordem fixa", () => {
  assert.deepEqual(detectHookTags("ACHADO QUE VALE CADA CENTAVO? Só R$ 39,90"), ["achado", "preco", "pergunta"]);
  assert.deepEqual(detectHookTags("Top 5 gadgets da Shopee"), ["lista"]);
  assert.deepEqual(detectHookTags("Testei por 30 dias: vale a pena?"), ["pergunta", "review"]);
  assert.deepEqual(detectHookTags("Fone A vs Fone B"), ["comparacao"]);
  assert.deepEqual(detectHookTags("Como usar o mop giratório, passo a passo"), ["tutorial"]);
  assert.deepEqual(detectHookTags("Antes e depois do tapete"), ["antes_depois"]);
  assert.deepEqual(detectHookTags("Corre que acaba hoje"), ["urgencia"]);
  assert.deepEqual(detectHookTags("O mais vendido da loja viralizou"), ["prova_social"]);
  assert.deepEqual(detectHookTags("Descobri esse achadinho"), ["achado"]);
});

test("detectHookTags junta título e anotação e ignora vazios", () => {
  assert.deepEqual(detectHookTags(null, undefined, ""), []);
  assert.deepEqual(detectHookTags("Fone bluetooth", "mostra o desconto de 40% off"), ["preco"]);
  assert.deepEqual(detectHookTags("Fone bluetooth"), []);
});

test("rótulos cobrem todas as tags e plataformas", () => {
  for (const tag of HOOK_TAGS) assert.ok(HOOK_TAG_LABEL[tag]);
  for (const platform of REFERENCE_PLATFORMS) assert.ok(PLATFORM_LABEL[platform]);
  assert.equal(HOOK_TAGS.length, 10, "lista igual à constraint do banco");
});

// ---------------------------------------------------------------------------
// oEmbed oficial
// ---------------------------------------------------------------------------

test("endpoints oEmbed: só TikTok e YouTube, hosts fixos e link como parâmetro", () => {
  assert.equal(
    oembedEndpoint("tiktok", "https://www.tiktok.com/@a/video/123456789012"),
    "https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40a%2Fvideo%2F123456789012",
  );
  assert.equal(
    oembedEndpoint("youtube", "https://www.youtube.com/shorts/dQw4w9WgXcQ"),
    "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fshorts%2FdQw4w9WgXcQ",
  );
  assert.equal(oembedEndpoint("instagram", "https://www.instagram.com/reel/x/"), null);
  assert.equal(oembedEndpoint("shopee", "https://shopee.com.br/x"), null);
  assert.equal(oembedEndpoint("mercado_livre", "https://produto.mercadolivre.com.br/x"), null);
});

test("parseOEmbedPayload guarda só título, autor e provedor (sem miniatura nem HTML)", () => {
  const parsed = parseOEmbedPayload(
    {
      title: "Achado\u0000 que vale\n cada centavo",
      author_name: "Loja SMK",
      author_url: "https://www.tiktok.com/@loja?lang=pt#x",
      provider_name: "TikTok",
      thumbnail_url: "https://p16.tiktokcdn.com/thumb.jpg",
      html: "<blockquote><script src=x></script></blockquote>",
    },
    "tiktok",
  );
  assert.deepEqual(parsed, {
    title: "Achado que vale cada centavo",
    authorName: "Loja SMK",
    authorUrl: "https://www.tiktok.com/@loja",
    providerName: "TikTok",
  });
});

test("parseOEmbedPayload recusa link de autor de outro domínio e corta textos longos", () => {
  const parsed = parseOEmbedPayload(
    { title: "x".repeat(900), author_name: "a", author_url: "https://evil.example/@a", provider_name: "YouTube" },
    "youtube",
  );
  assert.equal(parsed?.title?.length, 500);
  assert.equal(parsed?.authorUrl, null);
  assert.equal(parseOEmbedPayload({ author_url: "javascript:alert(1)", title: "t" }, "youtube")?.authorUrl, null);
  assert.equal(parseOEmbedPayload({ provider_name: "TikTok" }, "tiktok"), null, "sem título nem autor não serve");
  assert.equal(parseOEmbedPayload([], "tiktok"), null);
  assert.equal(parseOEmbedPayload(null, "tiktok"), null);
});

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" }, ...init });
}

test("fetchOEmbed chama só o endpoint oficial, sem seguir redirecionamento", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ title: "Short", author_name: "Canal", author_url: "https://www.youtube.com/@canal", provider_name: "YouTube" });
  };
  const result = await fetchOEmbed("youtube", "https://www.youtube.com/shorts/dQw4w9WgXcQ", fake);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /^https:\/\/www\.youtube\.com\/oembed\?/);
  assert.equal(calls[0].init?.redirect, "error");
  assert.ok(calls[0].init?.signal, "com tempo limite");
  assert.equal(result?.title, "Short");
});

test("fetchOEmbed não chama nada para plataforma sem oEmbed público", async () => {
  let called = false;
  const fake: FetchLike = async () => {
    called = true;
    return jsonResponse({});
  };
  assert.equal(await fetchOEmbed("instagram", "https://www.instagram.com/reel/abc/", fake), null);
  assert.equal(called, false);
});

test("fetchOEmbed devolve null em erro HTTP, JSON inválido, corpo grande, falha de rede e tempo esgotado", async () => {
  const url = "https://www.tiktok.com/@a/video/123456789012";
  assert.equal(await fetchOEmbed("tiktok", url, async () => new Response("not found", { status: 404 })), null);
  assert.equal(await fetchOEmbed("tiktok", url, async () => new Response("<html>", { status: 200 })), null);
  assert.equal(await fetchOEmbed("tiktok", url, async () => new Response("x".repeat(70_000), { status: 200 })), null);
  assert.equal(
    await fetchOEmbed("tiktok", url, async () => jsonResponse({ title: "t" }, { headers: { "content-length": "999999" } })),
    null,
  );
  assert.equal(await fetchOEmbed("tiktok", url, async () => { throw new TypeError("fetch failed"); }), null);
  // AbortSignal.timeout não segura o event loop; o timer abaixo simula a conexão aberta.
  const slow: FetchLike = (_input, init) =>
    new Promise((_resolve, reject) => {
      const open = setTimeout(() => {}, 5000);
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(open);
        reject(init.signal?.reason);
      });
    });
  assert.equal(await fetchOEmbed("tiktok", url, slow, 20), null);
});

// ---------------------------------------------------------------------------
// Entrada do formulário e linha gravada
// ---------------------------------------------------------------------------

test("parseReferenceCreate valida link, produto e tamanhos", () => {
  const input = parseReferenceCreate({
    url: " https://youtu.be/dQw4w9WgXcQ ",
    product_id: PRODUCT,
    hook_text: "  Preço na tela no primeiro segundo ",
    structure_notes: "",
    notes: "ok",
    title: "",
    author_name: "@canal",
  });
  assert.equal(input.link.url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(input.productId, PRODUCT);
  assert.equal(input.hookText, "Preço na tela no primeiro segundo");
  assert.equal(input.structureNotes, null);
  assert.equal(input.manualTitle, null);
  assert.equal(input.manualAuthor, "@canal");

  assert.throws(() => parseReferenceCreate({ url: "https://youtu.be/dQw4w9WgXcQ", product_id: "1; drop" }), /Produto inválido/);
  assert.throws(() => parseReferenceCreate({ url: "https://youtu.be/dQw4w9WgXcQ", hook_text: "x".repeat(301) }), /300/);
  assert.throws(() => parseReferenceCreate({ url: "https://youtu.be/dQw4w9WgXcQ", notes: "x".repeat(2001) }), /2000/);
  assert.throws(() => parseReferenceCreate({ url: 42 }), /Cole o link/);
});

test("parseReferenceUpdate e parseReferenceId", () => {
  assert.deepEqual(parseReferenceUpdate({ product_id: "", hook_text: "a", structure_notes: "b", notes: "" }), {
    productId: null,
    hookText: "a",
    structureNotes: "b",
    notes: null,
  });
  assert.equal(parseReferenceId(PRODUCT), PRODUCT);
  assert.throws(() => parseReferenceId("abc"), /Referência inválida/);
  assert.throws(() => parseReferenceId(null), ValidationError);
});

test("buildReferenceRow: oEmbed tem prioridade, marca a origem e calcula os padrões", () => {
  const input = parseReferenceCreate({
    url: "https://www.tiktok.com/@loja/video/7301234567890123456",
    hook_text: "pergunta se vale a pena",
    title: "título digitado",
    author_name: "autor digitado",
  });
  const now = new Date("2026-11-29T04:41:00.000Z");
  const withOembed = buildReferenceRow(
    input,
    { title: "Achado de R$ 20", authorName: "Loja", authorUrl: "https://www.tiktok.com/@loja", providerName: "TikTok" },
    now,
  );
  assert.equal(withOembed.title, "Achado de R$ 20");
  assert.equal(withOembed.author_name, "Loja");
  assert.equal(withOembed.metadata_source, "oembed");
  assert.equal(withOembed.metadata_fetched_at, "2026-11-29T04:41:00.000Z");
  assert.deepEqual(withOembed.hook_tags, ["achado", "preco", "review"]);
  assert.equal(withOembed.external_id, "7301234567890123456");
  assert.equal("usage" in withOembed, false, "uso é fixado pelo banco");

  const manual = buildReferenceRow(input, null, now);
  assert.equal(manual.title, "título digitado");
  assert.equal(manual.author_name, "autor digitado");
  assert.equal(manual.author_url, "https://www.tiktok.com/@loja", "perfil vem do próprio link");
  assert.equal(manual.metadata_source, "manual");
  assert.equal(manual.metadata_fetched_at, null);
});

test("buildReferenceRow: sem oEmbed nem autor digitado, usa o @ que já está no link", () => {
  const now = new Date("2026-11-29T04:41:00.000Z");
  const tiktok = buildReferenceRow(parseReferenceCreate({ url: "https://www.tiktok.com/@loja.smk/video/7301234567890123456" }), null, now);
  assert.equal(tiktok.author_name, "@loja.smk");
  assert.equal(tiktok.author_url, "https://www.tiktok.com/@loja.smk");
  assert.equal(tiktok.metadata_source, "manual");
  const instagram = buildReferenceRow(parseReferenceCreate({ url: "https://www.instagram.com/loja.smk/reel/C1aB2c3D4e5/" }), null, now);
  assert.equal(instagram.author_url, "https://www.instagram.com/loja.smk/");
  const youtube = buildReferenceRow(parseReferenceCreate({ url: "https://youtu.be/dQw4w9WgXcQ" }), null, now);
  assert.equal(youtube.author_name, null);
  assert.equal(youtube.author_url, null);
});

test("parseOEmbedPayload: resposta do TikTok só com o player (sem título nem autor) vira null", () => {
  // Formato real observado em 28/11/2026: version, type, html, provider_name, embed_product_id.
  assert.equal(
    parseOEmbedPayload(
      { version: "1.0", type: "video", html: "<iframe></iframe>", provider_url: "https://www.tiktok.com", provider_name: "TikTok", embed_product_id: "6718335390845095173", embed_type: "video" },
      "tiktok",
    ),
    null,
  );
});

test("host com underscore e link canônico longo demais são recusados no app (como no banco)", () => {
  assert.throws(() => parseReferenceUrl("https://a_b.shopee.com.br/x"), /Plataforma não aceita/);
  assert.throws(() => parseReferenceUrl(`https://shopee.com.br/${"ç".repeat(1000)}`), /Link longo demais/);
});
