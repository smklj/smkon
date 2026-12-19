# agents-architecture-state.md — Diagnóstico e Arquitetura dos Agentes 24/7 (Fase 0)

> Gerado por inspeção real de `src/app/(app)/agentes/`, `src/app/api/agents/worker/route.ts` e `docs/S14_*.md`.
> **Data:** 2026-12-19 | **Branch:** `main`

## 1. O que Já Existe
- **Painel de Governança:** `src/app/(app)/agentes/` (`page.tsx`, `actions.ts`, `[id]/page.tsx`) e `src/app/(app)/aprovacoes/page.tsx`.
- **Worker HTTP:** `src/app/api/agents/worker/route.ts` e camada de transporte em `src/lib/agents/executor/transport.ts` (`GEMINI_API_KEY`, `AI_GATEWAY_API_KEY`).
- **Documentação prévia:** `docs/S14_HANDOFF.md`, `docs/S14_PROGRESS.md`, `docs/S24_MISSOES.md`, `docs/S25_CAIXA_APROVACAO.md`.

## 2. O que Falta para Operação 24/7 Real
1. **Fase 1 (Executor S14 Durável):** Ativar Cron Trigger (`*/5 * * * *`) + Cloudflare Workflows (`step.do` + `waitForApproval` em **Aprovações**) + Kill Switch server-side verificado antes de cada passo e ferramenta.
2. **Fase 2 (Motor `SKILL.md` + Registry MCP):** Criar pasta `/skills/<slug>/SKILL.md` com frontmatter YAML e carregamento progressivo, ativando `catalog-guardian`, `support-crm-agent` e `ops-planner-sentinel`.
3. **Fase 3 (Fábrica de Mídia):** `media-studio-agent` selecionando produtos com `estoque > 0`, gerando rascunho de post para a loja, carrossel PNG/JPEG no R2 e `VideoCompositionSpec` 9:16 (com fallback explícito para Content Studio).
4. **Fase 4 (Publicação Automatizada):** Conectar `social-publisher-agent` aos novos adapters em `src/lib/integrations/adapters/` (`instagramAdapter`, `tiktokSocialAdapter`) usando o cofre AES-256-GCM já existente em `src/lib/integrations/core/`.
5. **Fase 5 (Hardening):** Testes de Kill Switch em voo, token expirado, estoque zerado pós-aprovação e prompt injection em tickets de suporte.

## 3. Próxima Ação Exata
Iniciar a **Fase 1** dos Agentes 24/7 (através de migration/tabelas `agent_runs`, `agent_run_steps`, `agent_approvals` + Kill Switch server-side) após confirmação do escopo de bindings Cloudflare.
