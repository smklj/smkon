# CONTINUITY_STATE.md — Estado de Continuidade da Sessão

> **Fonte ativa de memória persistente** para retomada em outro computador sem perda de contexto.

## 1. Metadados da Sessão
- **Data/Hora:** 2026-12-19 16:21:51 -03:00
- **Branch Git Atual:** `integration/audit-onto-main` (4 commits à frente de `origin/main` antes deste checkpoint)
- **Último Commit Anterior:** `172f89d` (`chore(rollout): include additive support_center_os01 migration and rollout manual actions`)
- **Resumo do Objetivo Geral:** Consolidar a auditoria e evolução da loja/painel (`integration/audit-onto-main`) e preparar a retomada dos 3 Master Prompts anexados pelo operador:
  1. Content Studio unificado de nível produção (Foto, Design, Vídeo, Áudio & IA);
  2. Motor autônomo de Agentes de IA 24/7 (Workflows, Cron, Skills `SKILL.md`, Fábrica de Mídia e Publicação);
  3. Conclusão e blindagem dos 17 Hubs de Integrações + Painel de Segurança & Admin.

---

## 2. Progresso por Fase

### A) Auditoria & Evolução da Loja Virtual (commits já presentes na branch)
- `[x]` `c3ef6d5` — **Lote 1:** restaura typecheck com `next typegen`, sincroniza `database.types.ts` e prontidão real dos provedores.
- `[x]` `c4c5ab1` — **Lote 2:** webhook fail-closed, checkout/pagamento 100% atômicos, frete server-side e guarda de polling.
- `[x]` `83854fb` — **Lote 3:** interligação bidirecional SSOT Painel ↔ Loja, cache determinístico, auditoria e resumo em `/painel`.
- `[x]` `172f89d` — **Rollout:** inclusão da migration aditiva `support_center_os01` e atualização de ações manuais de rollout.

### B) Master Prompt — 17 Hubs de Integrações & Segurança Admin
- `[ ]` **Fase 0:** Auditoria mecânica e `docs/INTEGRATIONS_AUDIT.md` (ainda não iniciado).
- `[ ]` **Fase 1:** Núcleo unificado (`integrations/core/`, `TokenVault`, `WebhookIngress`).
- `[ ]` **Fase 2:** Implementação dos 17 hubs em lotes (2A, 2B, 2C, 2D).
- `[ ]` **Fase 3:** Interligação real com o painel de Segurança & Admin.
- `[ ]` **Fase 4:** UX operacional dos hubs + RBAC.
- `[ ]` **Fase 5:** Revisão adversarial, testes e `docs/MANUAL_CREDENTIALS_GUIDE.md`.

### C) Master Prompt — Content Studio Unificado v2
- `[ ]` **Fase 0:** Auditoria, ADR, `docs/CONTENT_STUDIO_STATUS.md`, schema v2, tempo racional, `CommandHistoryManager`, `ShortcutManager`, `capabilities.ts`, sanitizador SVG e storage OPFS/IndexedDB (ainda não iniciado; há documentação prévia em `docs/STUDIO_*.md` e `docs/F*_*.md`).

### D) Master Prompt — Motor Autônomo de Agentes 24/7
- `[ ]` **Fase 0:** Auditoria e `docs/agents-architecture-state.md` (ainda não iniciado; há documentação prévia em `docs/S14_*.md`, `docs/S24_MISSOES.md`, `docs/S25_CAIXA_APROVACAO.md`).

---

## 3. Matriz dos 17 Hubs de Integração (Estado na Pausa)

| # | Integração | Status no Código (nesta sessão) | Próximo Passo |
|---|---|---|---|
| 1 | Instagram | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 2 | Facebook | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 3 | TikTok (Social) | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 4 | YouTube | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 5 | Pinterest | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 6 | LinkedIn | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 7 | X / Twitter | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 8 | Threads | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 9 | Mercado Livre | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 10 | Shopify | Pendente de auditoria da Fase 0 | Mapear em `docs/INTEGRATIONS_AUDIT.md` |
| 11 | Cakto / Káto | Pendente de confirmação do slug real no repo | Confirmar no repo na Fase 0 |
| 12 | TikTok Shop — Seller | Pendente de auditoria da Fase 0 | Separar do fluxo Social e Affiliate |
| 13 | TikTok Shop — Affiliate | Pendente de auditoria da Fase 0 | Separar do fluxo Social e Seller |
| 14 | Amazon Associados | Pendente de auditoria da Fase 0 | Mapear PA-API 5.0 / SigV4 |
| 15 | Stripe | Pendente de auditoria da Fase 0 | Verificar `Stripe-Signature`, idempotência, test/live |
| 16 | Meta Ads | Pendente de auditoria da Fase 0 | Mapear Marketing API / Ad Account |
| 17 | Google Ads | Pendente de auditoria da Fase 0 | Mapear Developer Token / MCC |

> **Nota:** Já existem arquivos históricos de referência em `docs/` (`INTEGRATION_STATUS.md`, `S11_HANDOFF.md`, `S17_HANDOFF.md`, `S18_HANDOFF.md`, `S19_HANDOFF.md`, `HOMOLOGACAO_MARKETPLACES_WEBHOOKS.md`, `PENDENCIAS_MANUAIS.md`). Use-os como base sem assumir que o status está atualizado sem conferir o código.

---

## 4. Decisões Arquiteturais Travadas (NÃO REVERTER)
- **Stack principal:** Next.js `16.5.1` + React `19.3.1` + Supabase (`@supabase/ssr`, `@supabase/supabase-js`) + Cloudflare via `vinext` / `@vinext/cloudflare` (`cf` CLI).
- **Mídia local já instalada:** `@huggingface/transformers` (`4.3.2`), `mediabunny` (`1.66.5`), `gsap` (`^3.15.1`).
- **Node:** `>=22.18 <23`, projeto ESM (`"type": "module"`).
- **Regras Next.js:** Manter o bloco `<!-- BEGIN:nextjs-agent-rules -->` em `AGENTS.md` (gerado automaticamente por `next dev`).
- **Higiene do repositório:** `supabase/.temp/` adicionado ao `.gitignore` para manter a árvore limpa.

---

## 5. Estado Técnico Atual
- **Nenhuma edição de código-fonte foi feita nesta sessão** (apenas criação dos arquivos de handoff/continuidade e ajuste do `.gitignore`).
- **Último estado de verificação:** Não reexecutado nesta pausa para evitar demora; no outro PC, validar imediatamente com:
  - `npm run typecheck` (`next typegen && tsc --noEmit`)
  - `npm run lint` (`eslint .`)
  - `npm test` (`node --test "tests/unit/**/*.test.ts"`)
  - `npm run build` (`next build`)

---

## 6. Dependências de Ambiente (SEM SEGREDOS)
- Arquivo de exemplo no repositório: `.env.example` (não alterado nesta sessão).
- **Nenhum segredo ou arquivo `.env` foi commitado.**
- Consultar `docs/SEGREDOS.md` e `docs/PENDENCIAS_MANUAIS.md` para os nomes das variáveis e ações manuais já catalogadas no projeto.

---

## 7. Próximo Passo Exato de Retomada
1. Confirmar com o usuário qual frente iniciar primeiro (1: **Content Studio Fase 0**, 2: **Agentes 24/7 Fase 0**, ou 3: **17 Hubs de Integrações Fase 0**), já que os 3 master prompts foram colados juntos nesta sessão.
2. Após a escolha, executar **exclusivamente a Fase 0 (somente leitura/auditoria + documentação)** da frente escolhida antes de editar código de produção.
