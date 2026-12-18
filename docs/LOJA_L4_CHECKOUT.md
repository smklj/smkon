# Loja L4 — Checkout enxuto e entrega digital automática

Branch `feature/store-l4-checkout`, empilhada no L3 (`feature/store-l3-carrinho`, PR #159), que está empilhado no L2 (#155).

## O que estava errado (diagnóstico)
| # | Problema | Onde | Efeito |
|---|---|---|---|
| 1 | Sem `MERCADO_PAGO_ACCESS_TOKEN` o checkout criava pedido real (baixando estoque) com QR Pix **ilustrativo** e a página do pedido ainda inventava um "copia e cola" | `api/store/checkout`, `pedido/[code]/page.tsx` (o modo de simulação de `mercado-pago/client.ts` continua no cliente compartilhado, mas o checkout não chega mais a ele) | Dado fingindo integração; estoque preso sem cobrança |
| 2 | A entrega digital nunca funcionava: o webhook gerava o token, gravava só o hash e **jogava o token fora**; a página do pedido montava o link com o hash (`/api/store/download/<hash>`), que a rota hasheava de novo → 404 | webhook MP, `repository.ts`, `download/[token]` | Comprador pago sem download |
| 3 | A rota de download lia `asset_path`/`external_url` da entrega (colunas que não existem); o arquivo está em `products.digital_asset_path`/`digital_external_url`. O bucket `digital-products` não existia | `download/[token]`, migrations | Mesmo com token certo, nada para baixar |
| 4 | Entregas sem `expires_at` (link eterno) | RPC `store_confirm_payment` | Sem validade |
| 5 | Preenchimento do endereço pelo CEP **quebrado em produção**: o navegador chamava `viacep.com.br`, bloqueado pela CSP da loja (`connect-src 'self' …supabase`) | `checkout/page.tsx` | O comprador digitava o endereço inteiro |
| 6 | Validação só no envio, com uma mensagem genérica; CPF aceitava qualquer 11 dígitos; bairro vazio virava "Centro"; 87 `style={{}}` | `checkout/page.tsx`, API | Erro tardio e pouco claro |
| 7 | Copy com promessa sem lastro: "CHECKOUT CRIPTOGRAFADO", "validação antifraude", "Reserva garantida por 30 min" | `checkout/page.tsx` | Anti-"cara de IA" e afirmação falsa |
| 8 | A API pública do pedido devolvia o hash do token de entrega (`access_token`) | `repository.ts` | Exposição desnecessária |

## O que mudou
- **Regras puras** `src/lib/commerce/checkout-form.ts`: CPF com dígito verificador, e-mail com sugestão de domínio (gmail.con → gmail.com), celular/fixo com DDD real, CEP, nome e sobrenome, UF; erro por campo com mensagem que diz o que fazer. A mesma função valida na tela (no blur) e na API (`fieldErrors` no 400).
- **Checkout em uma página** (`src/app/loja/checkout/page.tsx` + `CheckoutField`): três blocos (dados, entrega, pagamento), resumo fixo no desktop e recolhível no topo no celular, `aria-invalid`/`aria-describedby`, resumo dos erros e foco no primeiro campo inválido, CEP preenche rua/bairro/cidade/UF e leva o foco ao número, frete recalculado quando o pacote muda, botão que diz a ação e o valor ("Gerar Pix de R$ 428,00"). Erros do servidor com saída: cupom inválido (409) → "Remover cupom e continuar"; estoque → "Ajustar na sacola". Zero `style={{}}`; CSS no bloco "L4" de `store.css` com os tokens do L3.
- **CEP pelo servidor**: `GET /api/store/cep/[cep]` (ViaCEP com timeout de 5 s, cache de 1 dia, limite por IP). A CSP continua fechada.
- **Prontidão honesta**: `GET /api/store/checkout` devolve só sim/não (`payment.ready`, `shipping.live`, `email.ready`; nada sobre o webhook, que não precisa ser público). Sem Mercado Pago a tela mostra "Pagamentos aguardando configuração" e a API recusa com `503 payment_not_configured` **antes** de criar pedido. Sem Melhor Envio, pedido com item físico também é recusado (`503 shipping_not_configured`, tela "Frete aguardando configuração"): a tabela de estimativa serve para simular na sacola, não para cobrar. Produto digital continua vendendo. Pedidos antigos sem provedor mostram "Este pedido não tem cobrança ativa" em vez do QR ilustrativo.
- **Entrega digital** (`src/lib/commerce/digital-delivery.ts`, `src/lib/store/digital-delivery-service.ts`):
  - Na aprovação (webhook), o token cru fica em memória; o banco recebe o hash. Depois da RPC: `expires_at` = aprovação + 30 dias e `max_downloads` = 10; se houver provedor de e-mail, o comprador recebe os links (`/api/store/download/<token>`). Pagamento repetido (idempotente) não reenvia. O link do e-mail aberto com GET só mostra o botão "Baixar arquivo"; o acesso é contado no POST, para verificadores de link (Outlook Safe Links, prévias) não gastarem os 10 acessos. A página do pedido não afirma que o e-mail chegou ("se não chegarem, baixe por aqui").
  - Página do pedido: botão "Baixar" pela rota `GET /api/store/orders/[code]/downloads/[id]`, que exige o cookie de acesso do pedido (do checkout ou da confirmação do e-mail). Mostra acessos restantes e validade; expirado/esgotado diz o que fazer.
  - As duas rotas usam `openDelivery`: confere pagamento aprovado (reembolso/cancelamento encerra), revogação, validade (entrega antiga sem data vale criação + 30 dias, não para sempre) e limite; conta o acesso com update otimista; resolve a origem (arquivo no bucket **dentro do diretório da organização do produto** → URL assinada de 5 min; link https; instruções; senão "material sendo preparado"). Falha ao assinar devolve o acesso contado. Erro e instruções viram página HTML legível (`noindex`, `no-store`).
- **Bucket** `digital-products` (migration `20261212160000_store_digital_products_bucket.sql`, só arquivo): privado, 50 MB, owner/admin envia e lê só no diretório da própria organização; comprador e anônimo não leem. Teste SQL `store_digital_products_bucket.test.sql`.
- **E-mail** `src/lib/store/email.ts`: API HTTP do Resend via `fetch` (sem SDK, roda no Worker), só com `RESEND_API_KEY` + `STORE_EMAIL_FROM`. Sem elas: "Aguardando configuração" e nada é enviado. O log de erro guarda só o status HTTP (o corpo pode repetir e-mails).
- As páginas de erro/instrução/confirmação do download usam estilo em atributo: a CSP da loja exige nonce em `<style>` (conferido no E2E).

## Decisões
- **Sem Mercado Pago, sem pedido.** Criar pedido sem cobrança separava estoque e mostrava QR falso. A recusa vem antes de qualquer escrita.
- **E-mail por Resend opcional**: tem plano gratuito, mas é serviço novo; fica desligado até o owner decidir (PENDÊNCIAS). O download não depende dele.
- **Download pela página do pedido** usa o mesmo controle de acesso que já protege o pedido (cookie do checkout ou e-mail confirmado), em vez de reexpor tokens.
- **Validade 30 dias / 10 acessos**: o padrão que a RPC já usava para o limite; a validade é nova. Constantes em `digital-delivery.ts`.
- **Desconto Pix no servidor fica para o L4b**: exige mudar a RPC `store_create_order` (migration + testes SQL). Até lá a loja não anuncia desconto Pix (decisão do L1).
- O bloqueio "Pagamentos aguardando configuração" não esconde o formulário: a pessoa vê frete e total.

## Verificação (12/12/2026)
- `npm run typecheck` ok · `npm run lint` ok · `npm run test:unit` 816/816 · `npm run build` ok · `npm run build:vinext` ok · `npm run check:worker` OK (0,94 MB gzip).
- `npm run test:db` (Postgres 16 local, modo shim): 39 arquivos ok, incluindo `store_digital_products_bucket.test.sql`.
- `tests/e2e/store/store-l4-checkout-screens.mjs`: 86 verificações ok em 1440 e 390 px (CLS 0,000, zero erro de console/hidratação). Regressão `store-l3-cart-screens.mjs`: 86 ok.
- Screenshots em `docs/loja/l4/`.

## Correções da revisão do integrador (12/12/2026)
- Pedido cancelado no painel (muda só `status`) e pago depois, ou cancelado depois de pago sem estorno: `isOrderClosed` nega o download (`status` ou `payment_status` em cancelado/reembolsado) e o webhook não gera entrega nem e-mail (loga `mp.webhook.approved_on_closed_order`). Teste com `{ status: "cancelled", payment_status: "approved" }`.
- Webhook: erro passageiro da RPC `store_confirm_payment` responde 503 (o Mercado Pago reenvia) em vez de marcar pago por fora sem ledger e sem entrega. O caminho direto só vale quando a RPC não existe (`PGRST202`/`42883`).
- Botão do checkout diz só a ação ("Gerar Pix"); o valor fica no total, que o servidor recalcula.
- Fica com o Painel (#156): a RPC recusar aprovar pedido `cancelled` (registrar como pagamento a estornar).

## Riscos conhecidos (achados da revisão independente, não corrigidos aqui)
- **Acesso ao pedido por "código + e-mail"** (`orders/[code]/verify`, anterior ao L4): quem souber os dois abre o pedido e, desde o L4, também os downloads. Correção certa é mandar um código por e-mail (depende do provedor) — entra no L9 (área do cliente).
- Sem teste automatizado de `openDelivery` com banco (incremento otimista, devolução do acesso) nem do envio único no webhook; os scripts `tests/e2e/store/*-screens.mjs` são manuais (não rodam no CI).
- `npm run typecheck` falha localmente se rodar logo depois de `build:vinext` (tipos velhos em `.next/types`, igual na base); com `.next` limpo ou depois de `npm run build` passa.

## Fora do escopo / próximos
- L4b: desconto Pix aplicado na RPC `store_create_order` e anunciado na PDP/card/checkout.
- Tela de upload do arquivo digital e de prazos por produto: Painel (Agendamento 2).
- A página do pedido ainda tem estilos inline antigos fora dos blocos tocados (fica para o L9, área do cliente).
