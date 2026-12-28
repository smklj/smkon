# RESUME_NEXT_PC.md — Guia Rápido de Retomada

Ao retomar este projeto em outro computador ou em outra IA, **leia nesta ordem**:
1. `docs/GO_LIVE_HANDOFF.md` (estado exato da loja + checklist completo para colocar vendas/frete/e-mail no ar)
2. `docs/CONTINUITY_STATE.md` (memória técnica e baseline validada)
3. `AGENTS.md` (regras do repositório / Next.js 16)

## Regras Obrigatórias
- **Zero mocks / zero fake status / zero placeholders.**
- **Segurança:** nunca commitar segredos; webhooks sempre fail-closed; nunca aplicar migrations remotas no Supabase produção (`hpplboyysmfcjsnjrdmw`) sem autorização explícita do owner.
- **Qualidade:** validar sempre com `npm run typecheck`, `npm run test:unit`, `npm run build:vinext` e `npm run check:worker` (orçamento <= 3,00 MB gzip).

## Próximo Passo Imediato
Seguir os Passos 1 a 6 de `docs/GO_LIVE_HANDOFF.md`: configurar os secrets de produção (Mercado Pago, Melhor Envio, Resend) no Worker `smkon`, aplicar com autorização as migrations pendentes (`20261212160000_store_digital_products_bucket.sql` e `20261228120000_store_public_rate_limit_rpc.sql`), preencher `/admin/loja` (dados legais, CEP do CD, produtos reais com fotos WebP) e executar 1 pedido teste PIX real.
