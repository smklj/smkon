# Loja L7 — recuperação de carrinho abandonado

Entregue em 13/12/2026 na branch `feature/store-l7-carrinho-abandonado` (empilhada no L6).

## Como funciona
1. **Opt-in no checkout.** Abaixo do CPF: "Se eu não concluir agora, quero um lembrete desta sacola por e-mail" — caixa **desmarcada**. Só aparece quando a loja tem e-mail (Resend), rodada agendada ligada e chave de assinatura (`GET /api/store/checkout` → `cartRecovery.ready`). Sem isso, nada é oferecido (zero promessa vazia).
2. **Sacola persistida do cliente identificado.** Marcado + e-mail válido → `POST /api/store/cart-recovery` (`consent: true` obrigatório). O servidor lê o catálogo de agora, descarta demo/afiliado/esgotado, deriva a organização e grava `store_cart_recoveries` (uma por organização + e-mail). O aparelho guarda só um token aleatório (o banco guarda o hash) e, pelo `CartProvider`, mantém a sacola guardada igual à do aparelho; sacola vazia ou caixa desmarcada → `DELETE` (apaga).
3. **Regra de tempo.** 1º lembrete 1 h após a última mudança, 2º 24 h após; nunca entre 22 h e 8 h de Brasília (todo horário gravado é empurrado para 8 h e a rodada também espera se vencer de madrugada); nada depois de 7 dias parada; no máximo 2. Rodada de hora em hora (Cron Trigger `23 * * * *` → `POST /api/store/cart-recovery/run` com `Bearer CRON_SECRET`).
4. **Antes de cada envio** (`decideRecovery`): saiu → encerra; comprou com o mesmo e-mail depois da última mudança → `converted`; parada > 7 dias → `expired`; nada disponível → `empty`; catálogo fora do ar → espera (não manda nem encerra). Conversão = pagamento **aprovado** (webhook do Mercado Pago marca `converted`; a rodada só conta pedido `approved`): Pix gerado e não pago continua sendo abandono.
5. **Mensagem pronta** (`buildRecoveryMessage`): itens e subtotal com o preço de agora, botão "Voltar para a sacola", saída em 1 clique, sem urgência nem cupom inventados; HTML escapado; `List-Unsubscribe` + `List-Unsubscribe-Post` (RFC 8058). Links com UTM `utm_medium=email&utm_campaign=carrinho_abandonado` (a volta conta no funil do L5 como e-mail, sem dado pessoal na URL).
6. **Links do e-mail.** Token = id + HMAC(id, e-mail) com `STORE_TOKEN_ENCRYPTION_KEY` — chave própria, sem cair para a do Supabase (nada guardado; vale para os dois lembretes). A saída em 1 clique tem limite por sacola, não por IP (Gmail/Outlook usam poucos IPs). `/loja/carrinho/recuperar` repõe a sacola ao abrir (repetir não dobra — `upsertCartLine`), mas os lembretes só param no clique em "Ir para o pagamento"/"Ver sacola" (`confirm: true`): sandbox de link que executa JavaScript não clica. No mesmo aparelho, mexer na sacola depois disso atualiza os itens sem reabrir os lembretes. `/loja/carrinho/lembretes` só age no botão; a saída vai para `store_cart_recovery_optouts`, permanente naquela loja (o banco recusa reativar).
7. **Retenção.** `store_cart_recovery_purge()` (chamada em toda rodada) apaga encerradas e paradas há 30 dias; a lista de saída fica.

## Decisões
- **Consentimento explícito** (caixa desmarcada) em vez de legítimo interesse: é marketing por e-mail com dado identificado; mais seguro e auditável (`consent_at`). Custo: menos inscritos. Owner confirma em PENDÊNCIAS.
- **Anti-abuso (revisão do L7):** sem o token do aparelho, a contagem de lembretes nunca zera enquanto a linha existir (30 dias) e uma sacola viva não é sobrescrita: um e-mail digitado por terceiros recebe no máximo 2 lembretes por mês daquela loja. Só o primeiro nome, só letras, entra no e-mail (`safeFirstName`). E-mail que saiu não volta a ser guardado. Limite de 20 por 5 min por IP (em memória, por isolate). Risco residual aceito: sem double opt-in, até 2 e-mails/mês para um endereço digitado por outra pessoa, ambos com saída em 1 clique.
- **Falha do provedor** não conta como enviado e tenta de novo em 1 h; destinatário inválido encerra.
- **Leitura pelo Painel:** só owner/admin (há e-mail). Analista não lê.
- **Cron no Worker** (custo zero): dispatch por `controller.cron` em `cloudflare/worker.ts`, sem mexer no comportamento do cron dos agentes.

- **Catálogo fora do ar** encerra a rodada sem mexer em nada (as linhas vencidas não ocupam o limite rodada após rodada).

## Revisão independente (`revisor-smkon`)
2 bloqueantes e 4 importantes corrigidos no mesmo PR: abuso por e-mail de terceiros (contagem, sobrescrita, nome livre no e-mail), envio de madrugada (decisão e novas tentativas), conversão só com pagamento aprovado, restauração só para os lembretes no clique, limite da saída em 1 clique por sacola, chave HMAC própria; menores: rodada para com catálogo fora, sacola restaurada não reabre lembretes, erro de escrita registrado, corrida de dois envios. **Fica em aberto:** o script Playwright do L7 não roda no CI (é de captura, como os do L1–L5); despacho do cron sem teste unitário (coberto por leitura na revisão).

## Verificação (13/12/2026)
- `typecheck`, `lint` ok; `test:unit` 875/875 (17 novos em `tests/unit/store-cart-recovery.test.ts`); `test:db` 41 arquivos ok (22 asserções novas em `store_cart_recovery.test.sql`, Postgres 16 local); `build`, `build:vinext` ok; `check:worker` OK (0,97 MB gzip).
- `tests/e2e/store/store-l7-recovery-screens.mjs`: 91 verificações em 1440 e 390 px + API real (consentimento, prontidão, 401 da rodada, token inválido, GET de saída não age, noindex). Onde a tela depende do banco (sacola guardada, restaurada, saída registrada), a resposta da nossa API é fixada no teste — marcado no script. Regressão do checkout L4: 86 ok.
- **Não verificado:** envio real (sem chave do Resend nem banco nesta sessão) e o Cron Trigger na Cloudflare (sem deploy).
