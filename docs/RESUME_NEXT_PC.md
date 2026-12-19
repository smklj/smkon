# RESUME_NEXT_PC.md — Guia Rápido de Retomada

Ao retomar este projeto em outro computador, **leia primeiro**:
1. `docs/CONTINUITY_STATE.md` (fonte ativa de continuidade)
2. `AGENTS.md` (regras do repositório / Next.js 16)
3. Conforme a frente escolhida pelo usuário:
   - Integrações: `docs/INTEGRATION_STATUS.md`, `docs/PENDENCIAS_MANUAIS.md`
   - Content Studio: `docs/STUDIO_S0_PESQUISA_E_DOCUMENTO_V2.md`, `docs/STUDIO_M1_MOTOR_DE_RENDER.md`, `docs/STUDIO_M2_WORKSPACE.md`
   - Agentes 24/7: `docs/S14_HANDOFF.md`, `docs/S24_MISSOES.md`, `docs/S25_CAIXA_APROVACAO.md`

## Regras Obrigatórias
- **Zero mocks / zero fake status / zero placeholders.**
- **Segurança:** criptografia AES-256-GCM para tokens/credenciais, validação criptográfica de webhooks (timing-safe + idempotência), zero vazamento de segredos em logs/frontend.
- **Não refazer** os commits já concluídos na branch `integration/audit-onto-main` (`c3ef6d5`, `c4c5ab1`, `83854fb`, `172f89d`).
- **Comece pela Fase 0** da frente que o usuário escolher, sempre com Stop-Gate antes de avançar para código de produção.

## Próximo Passo Imediato
Perguntar/confirmar qual frente executar primeiro (Content Studio v2, Agentes 24/7 ou 17 Hubs de Integrações) e rodar `npm run typecheck && npm test` para confirmar a baseline local no novo PC.
