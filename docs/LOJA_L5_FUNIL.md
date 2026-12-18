# Loja L5 — funil, UTMs até o pedido e consentimento LGPD

Marco do Agendamento 1 (13/12/2026). Contrato: ADR-008 (com a nota de implementação do L5).

## O que existe agora

| Peça | Onde | O que faz |
|---|---|---|
| Contrato | `src/lib/analytics/events.ts` | Nomes fixos (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`), canais de receita (`own`, `affiliate`, `media`), validação do corpo vindo do navegador (`purchase` recusado) |
| Atribuição | `src/lib/analytics/attribution.ts` | Lê e saneia UTMs, classifica a origem (`paid_media`, `social`, `email`, `affiliate`, `organic_search`, `referral`, `direct`), primeiro toque + último não direto em 30 dias |
| Consentimento | `src/lib/analytics/consent.ts` | Cookie `smkon_consent` (`1.m1.k0.<seg>.<a\|r\|p>`), 12 meses, GPC, decisão do servidor |
| Navegador | `src/lib/analytics/browser.ts` | Sessão pseudônima (30 min), captura de origem, `sendBeacon`, nada sem medição permitida |
| Servidor | `src/lib/analytics/server.ts` | Grava evento (preço e organização lidos do banco), atribuição do pedido e `purchase`; `readFunnelRows` para o Painel |
| Leitura do Painel | `src/lib/analytics/funnel.ts` | `aggregateFunnel`: passos por sessão, conversões, receita por canal e origem, campanhas |
| API | `POST /api/store/events` | 204 gravado/descartado (recusa, GPC, robô), 400 fora do contrato, 413, 429, 503 sem banco |
| Disparos | PDP (`TrackViewItem`), `addItem` da sacola, abertura do checkout, webhook do Mercado Pago | Um evento por ação; repetição em < 1,5 s ignorada |
| Pedido | `POST /api/store/checkout` | Recebe `attribution`, confere de novo cookie de escolha e GPC, grava `store_order_attributions` (sem sessão) |
| Interface | `CookieConsent.tsx`, link "Cookies" no rodapé, `/loja/privacidade#cookies` | Banner fixo (sem CLS), "Recusar" e "Aceitar" com o mesmo peso, preferências por categoria |
| Banco | `20261213043000_store_funnel_events.sql` (só arquivo) | RLS leitura owner/admin/analyst, escrita só service_role, só acréscimo, organização conferida por gatilho, purchase único por pedido, purga de 13 meses |

## Decisões

1. **Canal de receita ≠ origem do tráfego.** `revenue_channel` diz de quem é a receita (venda própria ou comissão); `traffic_type` diz de onde veio a pessoa. Misturar os dois faria uma venda própria vinda de anúncio sumir de "vendas próprias".
2. **Medição própria por legítimo interesse; terceiros só com consentimento.** A medição é pseudônima (sessão aleatória, sem IP/nome/e-mail/CPF), fica só com a loja e some em 13 meses. Até a escolha, ela roda e nenhum script de terceiro carrega; "Recusar" apaga sessão e origem do aparelho e corta os envios; GPC conta como recusa enquanto não houver escolha. A troca para consentimento prévio é uma linha (`effectiveConsent`), registrada em PENDÊNCIAS para o owner decidir.
3. **O navegador não manda valor nem organização.** O servidor relê preço (da variação, quando houver), organização e canal no catálogo. `purchase` vindo do navegador é recusado; ele nasce no webhook, na aprovação, com `event_id` derivado do pedido.
4. **Atribuição "último clique não direto" com primeiro toque guardado.** Visita direta não apaga uma campanha dos últimos 30 dias; a origem do documento só é lida na primeira página da carga (numa SPA, `document.referrer` não muda).
5. **O pedido nunca leva a sessão de navegação** (revisão independente). O pedido identifica a pessoa; ligar a sessão a ele transformaria a navegação pseudônima em histórico de um comprador conhecido (LGPD art. 12). `store_order_attributions` não tem `session_id` e o `purchase` é proibido de ter sessão (check no banco). Consequência: o passo "compra" do funil conta pedidos, e a conversão checkout → compra é pedidos ÷ sessões que abriram o checkout.
6. **Valor do funil = vendas aprovadas, bruto.** Estorno/chargeback posterior não é descontado no funil (tabela só de acréscimo); receita líquida e conciliação ficam no financeiro (Painel A6).
7. **Pedido recusado e pago depois conta.** A RPC grava `status = 'cancelled'` na recusa; `isOrderClosed` passou a não tratar isso como encerramento, então a venda entra no funil e a entrega digital sai. Risco conhecido para o Painel/L4b: a recusa devolve o estoque e a aprovação posterior não volta a baixá-lo (está na RPC `store_confirm_payment`).
8. **Falha de medição nunca bloqueia compra.** Atribuição e `purchase` são gravados depois do pedido/confirmação e só registram log se falharem.
9. **Sem tabela, sem fingir.** Enquanto a migration não for aplicada, a API responde erro (503) e o log mostra `store.funnel.*_failed`; nada é simulado.

## Fora deste marco
- Pixels/analytics de terceiros (Meta, GA4, TikTok): a trava de consentimento está pronta (`currentConsent().marketing`), o carregador e a CSP entram no L10.
- Clique de saída para a Shopee (afiliado) como evento: o contrato do ADR-008 tem quatro eventos; um quinto exige ADR novo.
- Tela do funil no Painel: A5 (Agendamento 2) usa `readFunnelRows` + `aggregateFunnel`.
- Desconto Pix no servidor (L4b) segue na fila.

## Verificação
Ver o PR do L5 (saídas reais). Script de navegador: `tests/e2e/store/store-l5-funnel-screens.mjs` (87 verificações em 1440 e 390 px + API); screenshots em `docs/loja/l5/`.
