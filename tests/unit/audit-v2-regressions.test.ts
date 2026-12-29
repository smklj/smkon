import assert from "node:assert/strict";
import test from "node:test";
import { isMachineRoute } from "../../src/lib/supabase/machine-routes.ts";
import { isActive, NAV_ITEMS } from "../../src/lib/navigation.ts";
import { storeOpenGraph } from "../../src/lib/store/seo-metadata.ts";

test("Audit V2: /api/cron/expire-pix-orders é rota de máquina liberada no proxy", () => {
  assert.equal(isMachineRoute("/api/cron/expire-pix-orders"), true);
  assert.equal(isMachineRoute("/api/agents/worker"), true);
  assert.equal(isMachineRoute("/api/webhooks/mercadopago"), true);
  assert.equal(isMachineRoute("/api/admin/store/products"), false);
});

test("Audit V2: sidebar não destaca /admin junto com /admin/loja ou /admin/suporte", () => {
  assert.equal(isActive("/admin", "/admin"), true);
  assert.equal(isActive("/admin/integracoes", "/admin"), true);
  assert.equal(isActive("/admin/auditoria", "/admin"), true);
  assert.equal(isActive("/admin/loja", "/admin"), false);
  assert.equal(isActive("/admin/loja/pedidos", "/admin"), false);
  assert.equal(isActive("/admin/suporte", "/admin"), false);
  assert.equal(isActive("/admin/loja", "/admin/loja"), true);
  assert.equal(isActive("/admin/suporte", "/admin/suporte"), true);

  const overview = NAV_ITEMS.find((item) => item.href === "/painel");
  assert.ok(overview);
  assert.notEqual(overview.accent.toUpperCase(), "#FFFFFF");
});

test("Audit V2: storeOpenGraph preserva og-store.jpg por padrão quando a página filha não envia imagens", () => {
  const og = storeOpenGraph("SMKON Loja Oficial", {
    title: "Sobre a SMKON",
    url: "https://smkon.smkonlj.workers.dev/loja/sobre",
  });
  const images = Array.isArray(og.images) ? og.images : [];
  assert.ok(images.length >= 1, "deve incluir imagem OG padrão");
  const first = images[0] as { url?: string };
  assert.match(String(first?.url ?? ""), /\/brand\/og-store\.jpg$/);

  const custom = storeOpenGraph("SMKON Loja Oficial", {
    title: "Produto X",
    url: "https://smkon.smkonlj.workers.dev/loja/produtos/x",
    images: [{ url: "https://cdn.example.com/x.webp", alt: "Produto X" }],
  });
  const customImages = Array.isArray(custom.images) ? custom.images : [];
  assert.equal(customImages.length, 1);
  assert.equal((customImages[0] as { url?: string }).url, "https://cdn.example.com/x.webp");
});
