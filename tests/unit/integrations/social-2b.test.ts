import assert from "node:assert/strict";
import test from "node:test";
import {
  SOCIAL_2B_ADAPTERS,
  linkedinAdapter,
  pinterestAdapter,
  xAdapter,
} from "../../../src/lib/integrations/adapters/social-2b.ts";

test("lote 2B: todos os 3 adapters reportam ready_for_credentials sem env", () => {
  assert.equal(SOCIAL_2B_ADAPTERS.length, 3);
  for (const adapter of SOCIAL_2B_ADAPTERS) {
    const status = adapter.getConfigStatus({});
    assert.equal(status.status, "ready_for_credentials");
    assert.ok(status.missingEnvKeys.length > 0);
  }
});

test("lote 2B: X passa para operational quando env está completa", () => {
  const status = xAdapter.getConfigStatus({
    X_CLIENT_ID: "id",
    X_CLIENT_SECRET: "secret",
    X_REDIRECT_URI: "https://example.com/cb",
  });
  assert.equal(status.status, "operational");
});

test("lote 2B: testConnection valida Pinterest, LinkedIn e X com fetch injetado", async () => {
  const pin = await pinterestAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ username: "smkon_br" }), { status: 200 }),
  });
  assert.equal(pin.ok, true);
  assert.equal(pin.accountLabel, "@smkon_br");

  const li = await linkedinAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ name: "SMKON Oficial" }), { status: 200 }),
  });
  assert.equal(li.ok, true);
  assert.equal(li.accountLabel, "SMKON Oficial");

  const x = await xAdapter.testConnection({}, {
    accessToken: "tok",
    fetch: async () => new Response(JSON.stringify({ data: { username: "smkon" } }), { status: 200 }),
  });
  assert.equal(x.ok, true);
  assert.equal(x.accountLabel, "@smkon");
});
