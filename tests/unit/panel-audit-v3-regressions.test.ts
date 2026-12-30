import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { redactAuditData } from "../../src/lib/admin/audit.ts";
import { NAV_GROUPS, NAV_ITEMS, isActive } from "../../src/lib/navigation.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("P0-SEC-2: redactAuditData redige PII e tokens dentro de arrays aninhados (proposals[])", () => {
  const input = {
    social_links: {
      __quote_engine_v2: {
        proposals: [
          {
            protocol: "ORC-2026-01",
            shareToken: "segredo-hmac-1234567890",
            client: {
              name: "Maria Silva",
              email: "maria@example.com",
              phone: "11999999999",
            },
          },
        ],
      },
    },
  };
  const redacted = redactAuditData(input) as {
    social_links: {
      __quote_engine_v2: {
        proposals: Array<{
          protocol: string;
          shareToken: string;
          client: { name: string; email: string; phone: string };
        }>;
      };
    };
  };
  const proposal = redacted.social_links.__quote_engine_v2.proposals[0];
  assert.equal(proposal.protocol, "ORC-2026-01");
  assert.equal(proposal.shareToken, "[oculto]");
  assert.equal(proposal.client.email, "[oculto]");
  assert.equal(proposal.client.phone, "[oculto]");
});

test("P0-FUNC-1: /auth/callback trata type=recovery e type=invite também no ramo PKCE (code)", () => {
  const src = read("src/app/auth/callback/route.ts");
  const codeBranch = src.slice(src.indexOf("if (code)"), src.indexOf("if (tokenHash"));
  assert.match(codeBranch, /type === "invite" \|\| type === "recovery"/);
  assert.match(codeBranch, /\/conta\/senha\?next=/);
});

test("P0-FUNC-2: ReelsPreviewPlayer não inclui currentTime nas dependências do efeito de rAF", () => {
  const src = read("src/components/studio/ReelsPreviewPlayer.tsx");
  assert.doesNotMatch(src, /\[isPlaying,\s*currentTime,\s*totalDuration\]/);
  assert.match(src, /\[isPlaying,\s*totalDuration\]/);
});

test("P0-UI-1: .toast usa token var(--surface) em vez de fundo escuro fixo", () => {
  const css = read("src/styles/05-motion.css");
  const toastBlock = css.slice(css.indexOf(".toast {"), css.indexOf(".toast p"));
  assert.match(toastBlock, /background:\s*var\(--surface\)/);
  assert.doesNotMatch(toastBlock, /rgba\(26,\s*26,\s*26/);
});

test("P0-UI-2: store.css não declara :root sem escopo colidindo com --gold-soft do painel", () => {
  const css = read("src/app/loja/store.css");
  assert.doesNotMatch(css, /^:root\s*\{/m);
});

test("P0-SEC-2: quote-repository.ts não compartilha memoryBlob mutável entre tenants", () => {
  const src = read("src/lib/store/quote-repository.ts");
  assert.doesNotMatch(src, /let memoryBlob/);
});

test("P0-UI-4: QuotesAdminPanel define data-label nas tabelas mobile", () => {
  const src = read("src/components/admin/store/QuotesAdminPanel.tsx");
  assert.match(src, /data-label="Solução"/);
  assert.match(src, /data-label="Módulo"/);
  assert.match(src, /data-label="Integração"/);
  assert.match(src, /data-label="Protocolo"/);
});

test("P2-2 / P1-2: navegação inclui /calendario, agrupa módulos e remove acentos neon #00F0FF", () => {
  assert.ok(NAV_GROUPS.length >= 4);
  const calendario = NAV_ITEMS.find((item) => item.href === "/calendario");
  assert.ok(calendario, "rota /calendario deve constar em NAV_ITEMS");
  assert.equal(isActive("/calendario", "/calendario"), true);
  for (const item of NAV_ITEMS) {
    assert.doesNotMatch(item.accent, /#00f0ff/i, `acento neon proibido em ${item.label}`);
  }
});
