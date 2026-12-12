/**
 * M2.3 — mídia da biblioteca no Editor PRO: ids do documento, pedidos de assinatura,
 * camada nova a partir da imagem escolhida, chave de desenho por revisão da mídia e o
 * cache de bitmaps (lotes, renovação de URL, novas tentativas, ausente, memória).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStudioDocument } from "../../src/lib/studio/document/schema.ts";
import type { StudioDocument, StudioNode } from "../../src/lib/studio/document/types.ts";
import { insertNodeCommand } from "../../src/lib/studio/commands/commands.ts";
import { createHistory, execute } from "../../src/lib/studio/commands/history.ts";
import { documentAssetIds, heightForAspect, imageLayerFor, imageLayersUsing, parseCursor, parseSignRequest, signBatches } from "../../src/lib/studio/media/assets.ts";
import { MediaBitmapCache, MediaLoadError, type MediaCacheDeps } from "../../src/lib/studio/media/cache.ts";
import type { MediaResult, SignedUrls } from "../../src/lib/studio/media/types.ts";
import { buildRenderPlan, layerContentKey, planLayers } from "../../src/lib/studio/render/plan.ts";

const A = "1d000000-0000-4000-8000-00000000000a";
const B = "1d000000-0000-4000-8000-00000000000b";
const C = "1d000000-0000-4000-8000-00000000000c";
const D = "1d000000-0000-4000-8000-00000000000d";

function docWith(nodes: unknown[], pages: unknown[][] = []): StudioDocument {
  return parseStudioDocument({
    schema: 2,
    kind: pages.length ? "carousel" : "image",
    width: 1080,
    height: 1350,
    pages: [{ id: "p1", nodes }, ...pages.map((list, index) => ({ id: `p${index + 2}`, nodes: list }))],
  });
}

const image = (id: string, assetId: string, extra: Record<string, unknown> = {}) => ({ id, type: "image", assetId, x: 0, y: 0, width: 100, height: 100, ...extra });

test("documentAssetIds: imagens e máscaras de todas as páginas e grupos, sem repetir, na ordem", () => {
  const doc = docWith(
    [
      image("a", A),
      { id: "g", type: "group", children: [image("b", B), { id: "t", type: "text", text: "oi", x: 0, y: 0, size: 20, color: "#fff", font: "body", mask: { assetId: C } }] },
      image("a2", A),
    ],
    [[image("d", D)]],
  );
  assert.deepEqual(documentAssetIds(doc), [A, B, C, D]);
  assert.deepEqual(imageLayersUsing(doc, A).map((layer) => layer.id), ["a", "a2"]);
  assert.deepEqual(imageLayersUsing(doc, C).map((layer) => layer.id), ["t"]);
});

test("signBatches e parseSignRequest: só uuids, sem repetição, lotes de 50", () => {
  const many = Array.from({ length: 120 }, (_, i) => `1d000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const batches = signBatches([...many, many[0], "nao-e-uuid", "../../etc"]);
  assert.deepEqual(batches.map((b) => b.length), [50, 50, 20]);
  assert.equal(new Set(batches.flat()).size, 120);
  assert.deepEqual(parseSignRequest([A, A, B]), [A, B]);
  assert.equal(parseSignRequest([]), null);
  assert.equal(parseSignRequest("x"), null);
  assert.equal(parseSignRequest([A, "x"]), null);
  assert.equal(parseSignRequest(many.slice(0, 51)), null);
  assert.equal(parseCursor(undefined), null);
  assert.equal(parseCursor(""), null);
  assert.equal(parseCursor("abc"), "abc");
  assert.equal(parseCursor(42), undefined);
  assert.equal(parseCursor("x".repeat(600)), undefined);
});

test("imageLayerFor: proporção original, até 80% do documento, sem ampliar, centrada e id único", () => {
  const doc = docWith([image("imagem-produto", A)]);
  const big = imageLayerFor(doc, 0, { id: B, name: "Produto.JPG", width: 4000, height: 2000 });
  assert.equal(big.width, 864); // 80% de 1080
  assert.equal(big.height, 432); // mesma proporção 2:1
  assert.equal(big.x, Math.round(540 - 432));
  assert.equal(big.y, Math.round(675 - 216));
  assert.equal(big.fit, "contain");
  assert.equal(big.name, "Produto");
  assert.equal(big.id, "imagem-produto-2");
  const tall = imageLayerFor(doc, 0, { id: B, name: "alta.png", width: 1000, height: 4000 });
  assert.equal(tall.height, 1080); // 80% de 1350
  assert.equal(tall.width, 270);
  const small = imageLayerFor(doc, 0, { id: B, name: "ícone.png", width: 200, height: 100 }, { x: 100, y: 100 });
  assert.deepEqual([small.width, small.height, small.x, small.y], [200, 100, 0, 50]);
  assert.throws(() => imageLayerFor(doc, 0, { id: B, name: "x", width: 0, height: 10 }), /sem tamanho/);
  // A camada criada passa pelo validador do documento e pelo histórico.
  const history = execute(createHistory(doc), insertNodeCommand({ pageIndex: 0, node: big as StudioNode, location: { parentId: null, index: 1 }, label: "Inserir" }), { validate: parseStudioDocument });
  assert.equal(history.doc.pages[0].nodes.length, 2);
  assert.equal(heightForAspect(500, { width: 4000, height: 2000 }), 250);
  assert.equal(heightForAspect(1, { width: 4000, height: 1 }), 1);
});

test("chave de desenho: revisão da mídia muda só a camada de imagem; revisão 0 não muda nada", () => {
  const doc = docWith([image("a", A), image("b", B), { id: "r", type: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#fff" }]);
  const base = planLayers(buildRenderPlan(doc).items).map((item) => item.contentKey);
  const zero = planLayers(buildRenderPlan(doc, 0, { assetRevision: () => 0 }).items).map((item) => item.contentKey);
  assert.deepEqual(zero, base);
  const bumped = planLayers(buildRenderPlan(doc, 0, { assetRevision: (id) => (id === A ? 1 : 0) }).items).map((item) => item.contentKey);
  assert.notEqual(bumped[0], base[0]);
  assert.equal(bumped[1], base[1]);
  assert.equal(bumped[2], base[2]);
  const page = { id: "p1", layers: [] };
  assert.equal(
    layerContentKey(doc.pages[0].nodes[2] as never, { page, width: 1080, height: 1350, assetRevision: () => 7 }),
    layerContentKey(doc.pages[0].nodes[2] as never, { page, width: 1080, height: 1350 }),
  );
});

// ---- cache de bitmaps ---------------------------------------------------------------------

type Bitmap = { id: string; closed: boolean };

function harness(options: { sign?: (ids: string[]) => Promise<MediaResult<SignedUrls>>; load?: MediaCacheDeps<Bitmap>["load"]; budgetBytes?: number } = {}) {
  let now = 1_000_000;
  const timers: Array<{ at: number; run: () => void; id: number }> = [];
  let timerId = 0;
  const signCalls: string[][] = [];
  const loadCalls: string[] = [];
  const ready: string[] = [];
  const bitmaps: Bitmap[] = [];
  const known = new Set([A, B, C]);
  const cache = new MediaBitmapCache<Bitmap>({
    now: () => now,
    setTimer: (run, ms) => {
      const id = ++timerId;
      timers.push({ at: now + ms, run, id });
      return id;
    },
    clearTimer: (handle) => {
      const index = timers.findIndex((timer) => timer.id === handle);
      if (index >= 0) timers.splice(index, 1);
    },
    sign:
      options.sign ??
      (async (ids) => {
        signCalls.push(ids);
        return { ok: true, urls: Object.fromEntries(ids.filter((id) => known.has(id)).map((id) => [id, `https://storage.test/${id}?t=${now}`])), expiresAt: now + 585_000 };
      }),
    load:
      options.load ??
      (async (url) => {
        loadCalls.push(url);
        const bitmap = { id: url, closed: false };
        bitmaps.push(bitmap);
        return { bitmap, width: 400, height: 200 };
      }),
    close: (bitmap) => {
      bitmap.closed = true;
    },
    onReady: (ids) => ready.push(...ids),
    budgetBytes: options.budgetBytes,
  });
  const settle = async () => {
    for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const advance = async (ms: number) => {
    now += ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const due = timers[0];
      if (!due || due.at > now) break;
      timers.shift();
      due.run();
      await settle();
    }
    await settle();
  };
  return { cache, signCalls, loadCalls, ready, bitmaps, timers, settle, advance, setNow: (value: number) => (now = value), get now() { return now; }, known };
}

test("cache: um pedido de assinatura por lote, só os ids do documento, e avisa quando fica pronto", async () => {
  const h = harness();
  h.cache.want([A, B]);
  assert.equal(h.cache.info(A)?.state, "carregando");
  await h.settle();
  assert.deepEqual(h.signCalls, [[A, B]]);
  assert.equal(h.cache.info(A)?.state, "pronto");
  assert.deepEqual([h.cache.info(A)?.width, h.cache.info(A)?.height], [400, 200]);
  assert.deepEqual(h.ready.sort(), [A, B].sort());
  assert.ok(h.cache.get(A));
  // Pedir de novo o que já está pronto não assina nem baixa outra vez.
  h.cache.want([A, B]);
  await h.settle();
  assert.equal(h.signCalls.length, 1);
  assert.equal(h.loadCalls.length, 2);
});

test("cache: id fora da biblioteca vira 'ausente' sem novas tentativas; id inválido idem", async () => {
  const h = harness();
  h.cache.want([D, "nao-e-uuid"]);
  await h.advance(60_000);
  assert.equal(h.cache.info(D)?.state, "ausente");
  assert.match(h.cache.info(D)?.message ?? "", /não está na biblioteca/);
  assert.equal(h.cache.info("nao-e-uuid")?.state, "ausente");
  assert.equal(h.signCalls.length, 1);
  assert.equal(h.cache.get(D), undefined);
});

test("cache: servidor fora tenta de novo com espera crescente, para com motivo e volta com 'Tentar de novo'", async () => {
  let failing = true;
  const calls: number[] = [];
  const h = harness({
    sign: async (ids) => {
      calls.push(ids.length);
      if (failing) throw new Error("Failed to fetch");
      return { ok: true, urls: { [A]: "https://storage.test/a" }, expiresAt: Date.now() * 2 };
    },
  });
  h.cache.want([A]);
  await h.settle();
  assert.equal(h.cache.info(A)?.state, "carregando");
  assert.match(h.cache.info(A)?.message ?? "", /Nova tentativa em 1 s/);
  await h.advance(1_000);
  await h.advance(3_000);
  await h.advance(9_000);
  assert.equal(calls.length, 4);
  assert.equal(h.cache.info(A)?.state, "erro");
  assert.match(h.cache.info(A)?.message ?? "", /Sem conexão/);
  await h.advance(60_000);
  assert.equal(calls.length, 4, "parou de tentar sozinho");
  failing = false;
  h.cache.retry(A);
  await h.settle();
  assert.equal(h.cache.info(A)?.state, "pronto");
  assert.equal(h.cache.info(A)?.attempts, 0);
});

test("cache: escolher de novo (ensure) depois de falha definitiva ou de mídia restaurada tenta outra vez", async () => {
  let failing = true;
  let archived = true;
  const h = harness({
    sign: async (ids) => {
      if (failing) throw new Error("Failed to fetch");
      return { ok: true, urls: archived ? {} : Object.fromEntries(ids.map((id) => [id, `https://storage.test/${id}`])), expiresAt: Date.now() * 2 };
    },
  });
  h.cache.want([A]);
  await h.settle();
  await h.advance(1_000);
  await h.advance(3_000);
  await h.advance(9_000);
  assert.equal(h.cache.info(A)?.state, "erro");
  failing = false;
  // Rede voltou: o seletor manda a URL da miniatura e espera a imagem.
  h.cache.seed(A, "https://storage.test/miniatura-a", Date.now() * 2);
  const repick = await h.cache.ensure([A], 5_000);
  assert.deepEqual(repick.ready, [A], "a falha antiga não responde sozinha");
  assert.equal(h.cache.info(A)?.attempts, 0);
  // Arquivada: fica ausente; restaurada na biblioteca, escolher de novo funciona.
  const absent = await h.cache.ensure([B], 5_000);
  assert.equal(absent.failed[0]?.state, "ausente");
  archived = false;
  const restored = await h.cache.ensure([B], 5_000);
  assert.deepEqual(restored.ready, [B]);
});

test("cache: sessão vencida não fica tentando", async () => {
  let calls = 0;
  const h = harness({ sign: async () => (calls++, { ok: false, code: "sem_sessao", message: "Sessão expirada: entre de novo para usar a biblioteca." }) });
  h.cache.want([A]);
  await h.advance(30_000);
  assert.equal(calls, 1);
  assert.equal(h.cache.info(A)?.state, "erro");
  assert.match(h.cache.info(A)?.message ?? "", /Sessão expirada/);
});

test("cache: URL recusada (vencida) é assinada de novo uma vez antes de contar tentativa", async () => {
  let first = true;
  const h = harness({
    load: async (url) => {
      if (first) {
        first = false;
        throw new MediaLoadError("O armazenamento recusou a imagem (HTTP 400).", { status: 400 });
      }
      return { bitmap: { id: url, closed: false }, width: 10, height: 10 };
    },
  });
  h.cache.want([A]);
  await h.settle();
  assert.equal(h.signCalls.length, 2);
  assert.equal(h.cache.info(A)?.state, "pronto");
  assert.equal(h.cache.info(A)?.attempts, 0);
});

test("cache: URL perto de expirar é renovada antes de baixar; URL boa da miniatura é aproveitada", async () => {
  const h = harness();
  h.cache.seed(A, "https://storage.test/miniatura-a", h.now + 30_000); // vence em 30 s (< 60 s de margem)
  h.cache.seed(B, "https://storage.test/miniatura-b", h.now + 500_000);
  h.cache.want([A, B]);
  await h.settle();
  assert.deepEqual(h.signCalls, [[A]]);
  assert.ok(h.loadCalls.includes("https://storage.test/miniatura-b"));
  assert.ok(!h.loadCalls.includes("https://storage.test/miniatura-a"));
  assert.equal(h.cache.info(A)?.state, "pronto");
});

test("cache: arquivo que não decodifica para na hora (sem tentar de novo); 404 também", async () => {
  const h = harness({
    load: async (url) => {
      if (url.includes(A)) throw new MediaLoadError("O arquivo não é uma imagem que este navegador consegue abrir.", { retryable: false });
      throw new MediaLoadError("O armazenamento recusou a imagem (HTTP 404).", { status: 404 });
    },
  });
  h.cache.want([A, B]);
  await h.settle();
  assert.equal(h.cache.info(A)?.state, "erro");
  assert.equal(h.cache.info(B)?.state, "erro");
  assert.equal(h.timers.length, 0);
});

test("cache: ensure espera pronto ou falha definitiva, e estoura o tempo sem pendurar", async () => {
  const h = harness();
  const result = await h.cache.ensure([A, D]);
  assert.deepEqual(result.ready, [A]);
  assert.deepEqual(result.failed.map((item) => [item.id, item.state]), [[D, "ausente"]]);
  const never = harness({ load: () => new Promise(() => undefined) });
  const pending = never.cache.ensure([A], 5_000);
  await never.advance(5_000);
  const timedOut = await pending;
  assert.deepEqual(timedOut.ready, []);
  assert.equal(timedOut.failed[0].state, "carregando");
});

test("cache: memória — o que o documento usa nunca sai; o resto sai do mais antigo e o bitmap é fechado", async () => {
  // Cada bitmap = 400×200×4 = 320 000 bytes; teto para dois.
  const h = harness({ budgetBytes: 700_000 });
  h.cache.want([A, B, C]);
  await h.settle();
  assert.equal(h.cache.memoryBytes, 960_000, "os três são do documento: ficam mesmo acima do teto");
  h.cache.want([C]);
  assert.ok(h.cache.memoryBytes <= 700_000);
  assert.equal(h.cache.info(A), null, "o mais antigo saiu");
  assert.ok(h.cache.info(C));
  assert.equal(h.bitmaps.filter((bitmap) => bitmap.closed).length, 1);
});

test("cache: dispose aborta downloads, fecha bitmaps e solta quem espera", async () => {
  let aborted = false;
  const h = harness({
    load: (_url, signal) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          aborted = true;
          reject(new Error("abort"));
        });
      }),
  });
  const waiting = h.cache.ensure([A]);
  await h.settle();
  h.cache.dispose();
  const result = await waiting;
  assert.ok(aborted);
  assert.deepEqual(result.ready, []);
});
