import { test } from "node:test";
import assert from "node:assert/strict";

import { createDurationProbe, probeWithRetry } from "../../src/lib/scene/media-probe.ts";

const noSleep = async () => {};

test("probeWithRetry: erro passageiro ganha nova tentativa e devolve a duração", async () => {
  let calls = 0;
  const waits: number[] = [];
  const duration = await probeWithRetry(
    async () => {
      calls += 1;
      if (calls < 3) throw new Error("rede");
      return 2;
    },
    "https://x/a.mp4",
    { attempts: 3, backoffMs: 100, sleep: async (ms) => void waits.push(ms) },
  );
  assert.equal(duration, 2);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [100, 200]);
});

test("probeWithRetry: duração inválida conta como falha e esgota as tentativas", async () => {
  let calls = 0;
  await assert.rejects(
    probeWithRetry(async () => (calls += 1, Number.NaN), "u", { attempts: 2, sleep: noSleep }),
    /Duração inválida/,
  );
  assert.equal(calls, 2);
  await assert.rejects(probeWithRetry(async () => 0, "u", { attempts: 1, sleep: noSleep }), /Duração inválida/);
  await assert.rejects(probeWithRetry(async () => Infinity, "u", { attempts: 1, sleep: noSleep }), /Duração inválida/);
});

test("probeWithRetry: devolve o último erro e aceita tentativas mínimas de 1", async () => {
  let calls = 0;
  await assert.rejects(
    probeWithRetry(async () => { calls += 1; throw new Error(`falha ${calls}`); }, "u", { attempts: 0, sleep: noSleep }),
    /falha 1/,
  );
  assert.equal(calls, 1);
});

test("createDurationProbe: a mesma URL é lida uma vez, inclusive em chamadas simultâneas", async () => {
  let calls = 0;
  const probe = createDurationProbe(async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return 2;
  }, { sleep: noSleep });
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => probe("https://x/a.mp4")));
  assert.deepEqual(all, [2, 2, 2, 2, 2]);
  assert.equal(calls, 1);
  assert.equal(await probe("https://x/a.mp4"), 2);
  assert.equal(calls, 1);
  assert.equal(await probe("https://x/b.mp4"), 2);
  assert.equal(calls, 2);
});

test("createDurationProbe: falha não fica em cache (a próxima escolha tenta de novo)", async () => {
  let fail = true;
  let calls = 0;
  const probe = createDurationProbe(async () => {
    calls += 1;
    if (fail) throw new Error("fora do ar");
    return 4.5;
  }, { attempts: 1, sleep: noSleep });
  await assert.rejects(probe("u"), /fora do ar/);
  // Deixa o catch interno limpar o cache.
  await new Promise((resolve) => setImmediate(resolve));
  fail = false;
  assert.equal(await probe("u"), 4.5);
  assert.equal(calls, 2);
});
