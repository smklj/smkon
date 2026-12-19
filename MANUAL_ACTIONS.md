# MANUAL_ACTIONS — Ações Externas e Autorizações do Owner (SMKON)

Este arquivo consolida tudo o que depende de ação humana externa (credenciais, webhooks em terceiros, aplicação remota de migrations no Supabase e deploy/merge em produção), em alinhamento com [docs/PENDENCIAS_MANUAIS.md](docs/PENDENCIAS_MANUAIS.md).

---

## 1. Aplicação Remota das Novas Migrations (Ordem: Staging `xoyasrizivadxnpmzzno` → Produção `hpplboyysmfcjsnjrdmw`)

> **Regra de governança:** nenhuma migration foi aplicada automaticamente ao Supabase hospedado. Reative primeiro o projeto de staging (`xoyasrizivadxnpmzzno`) no Dashboard da Supabase se estiver pausado (`INACTIVE`).

1. **`supabase/migrations/20261219110000_store_financial_atomic_guards.sql`** (Lote 2)
   - Blinda `store_confirm_payment` contra pagamento tardio em pedido já cancelado/reembolsado e instala gatilhos `audit_row_change()` em `store_settings`, `store_coupons`, `product_variants`, `store_orders` e `store_payments`.
   - Validação SQL: executar `supabase/tests/store_financial_atomic_guards.test.sql`.
2. **`supabase/migrations/20261219120000_store_settings_ssot_legal.sql`** (Lote 3)
   - Unifica idempotentemente todas as colunas de `store_settings` e adiciona os campos legais do Decreto 7.962/2013 (`legal_business_name`, `legal_document`, `legal_address`, `support_hours_label`).
3. **`supabase/migrations/20261219130000_support_center_os01.sql`** (Lotes 5–7 / OS-01)
   - Cria o schema completo da Central de Atendimento Profissional (`support_departments`, `support_categories`, `support_agents`, `support_sla_config`, `support_incidents`, `support_tickets`, `support_messages`, `support_attachments`, `support_ticket_events`, `support_ticket_presence`, `support_canned_responses`, `support_kb_articles`, `support_csat_ratings`, `support_qa_reviews`) + RLS estrito + `support_bootstrap_workspace()`.
   - Validação SQL: executar `supabase/tests/support_center_os01.test.sql`.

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

## 3. Supabase Storage (Bucket Privado de Anexos do Suporte)

- Criar no Supabase Dashboard → Storage o bucket **privado** `support-attachments` (público: **OFF**, limite de arquivo: **10 MB**, MIME permitidos: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`).

---

## 4. Revisão, Merge e Deploy

- A branch dedicada **`feature/audit-store-admin-support`** contém 1 commit atômico por lote aprovado.
- **Não** foi feito merge na `main` nem deploy em produção (conforme regras de governança do repositório). Após sua revisão:
  1. Abrir PR de `feature/audit-store-admin-support` → `main`.
  2. Aplicar as 3 migrations acima em staging → validar → aplicar em produção.
  3. Autorizar o merge na `main` para disparar o workflow de deploy do Cloudflare Worker (`smkon`).
