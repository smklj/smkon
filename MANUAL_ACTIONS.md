# MANUAL_ACTIONS — Ações Externas e Autorizações do Owner (SMKON)

Este arquivo consolida tudo o que depende de ação humana externa (credenciais, webhooks em terceiros, aplicação remota de migrations no Supabase e deploy/merge em produção), em alinhamento com [docs/PENDENCIAS_MANUAIS.md](docs/PENDENCIAS_MANUAIS.md).

---

## 1. Aplicação Remota das Novas Migrations (CONCLUÍDO — Staging `xoyasrizivadxnpmzzno` e Produção `hpplboyysmfcjsnjrdmw`)

> **Status:** Aplicadas com autorização explícita do owner em staging e produção, verificadas com 14 tabelas de suporte com RLS ativo, 4 colunas legais em `store_settings` e RPCs `store_confirm_payment` + `support_bootstrap_workspace` operacionais.

1. **`supabase/migrations/20261219110000_store_financial_atomic_guards.sql`** — Aplicada em Staging e Produção.
2. **`supabase/migrations/20261219120000_store_settings_ssot_legal.sql`** — Aplicada em Staging e Produção.
3. **`supabase/migrations/20261219130000_support_center_os01.sql`** — Aplicada em Staging e Produção (com compatibilidade aditiva sobre `20261219010000_support_center_foundation`).

---

## 2. Segredos no Cloudflare Workers (`worker: smkon`)

Cadastrar via `npx wrangler secret put <NOME>` ou **Cloudflare Dashboard → Workers & Pages → `smkon` → Settings → Variables and Secrets**:

| Variável | Obrigatória para | Observação |
|---|---|---|
| `SUPABASE_SECRET_KEY` | Checkout atômico, webhooks, gestão de produtos/cupons/variações e Central de Suporte | Sem ela, rotas `service_role` retornam `503` (fail-closed). |
| `STORE_TOKEN_ENCRYPTION_KEY` | Assinatura HMAC de cookies de pedidos (`/loja/pedido/[code]`) e protocolos de suporte (`/loja/suporte`) | Gerar com `openssl rand -base64 32` (mínimo 32 caracteres). |
| `MERCADO_PAGO_ACCESS_TOKEN` | Cobrança real PIX, Cartão (Checkout Pro) e Boleto | Sem ele, checkout opera apenas em modo simulação. |
| `MERCADO_PAGO_WEBHOOK_SECRET` | **Obrigatório (fail-closed)** em `POST /api/webhooks/mercadopago` | Copiar do painel Mercado Pago → Webhooks → URL `https://<domínio>/api/webhooks/mercadopago`. Sem este segredo, o endpoint responde `503`. |
| `MELHOR_ENVIO_TOKEN` + `MELHOR_ENVIO_SANDBOX=false` | Cotação real PAC/SEDEX | Sem o token, a vitrine exibe tabela contingencial sinalizada como estimativa. |
| `GEMINI_API_KEY` + `AGENT_MODEL` + `AI_MONTHLY_BUDGET_USD` | Refinamento opcional da IA assistiva no Studio e na Central de Suporte | Sem a chave, a Central de Suporte continua operando 100% com a triagem heurística local (custo R$ 0). |

---

## 3. Supabase Storage (CONCLUÍDO)

- Bucket privado `support-attachments` (`public = false`) verificado e ativo em produção (`hpplboyysmfcjsnjrdmw`).

---

## 4. Revisão, Merge e Deploy (CONCLUÍDO)

- Branch `feature/audit-store-admin-support` mesclada em `main` e publicada no GitHub + Cloudflare Worker (`smkon`) com autorização do owner.
