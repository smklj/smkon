# Pendências manuais do owner (checklist único)

Só entra aqui o que **depende de ação humana**: criar ou conectar conta, autorizar OAuth, gerar chave, configurar webhook em terceiro, colar credencial no painel da Cloudflare, no GitHub ou na tela de Integrações, e autorizações que as regras do projeto reservam ao owner (merge, migration remota, deploy de produção).

Cada agendamento **acrescenta** linhas aqui quando deixa algo pronto esperando credencial, e **marca `[x]`** quando confirma que funcionou. Nunca apague histórico: marque e mova para "Concluídas".

Formato obrigatório:
`[Frente] | [Serviço] | [Para que serve] | [Onde gerar a chave/conectar] | [Variável de ambiente ou tela do painel] | [Como validar que funcionou]`

Onde colar cada tipo de valor (Cloudflare):
- **Segredo de servidor** → `npx wrangler secret put NOME` ou Dashboard → Workers & Pages → `smkon` → Settings → Variables and Secrets (tipo *Secret*).
- **`NEXT_PUBLIC_*`** (vai embutido no build) → GitHub → Settings → Secrets and variables → Actions, e repassar no passo de build do `.github/workflows/cloudflare-deploy.yml`.

---

## Autorizações (regras do projeto)
- [x] Fase 0 | GitHub | Merge do PR da Fase 0 (Vercel → Cloudflare) na `main` | GitHub → PR #143 | — | CI verde no PR; depois do merge, workflow "Cloudflare Deploy" verde

## Infraestrutura Cloudflare
- [ ] Fase 0 | Cloudflare R2 | Hospedar o runtime ONNX do transcritor (WASM asyncify de ~27 MB, acima do limite de 25 MiB por arquivo do Workers Assets) e, depois, modelos do Studio | Dashboard → R2 → "Enable R2" (camada grátis: 10 GB) → criar bucket `smkon-studio-assets` → domínio público ou `r2.dev` → CORS `GET, HEAD` para o domínio do site | GitHub Secret `NEXT_PUBLIC_ORT_CDN_URL` (repassar no build do deploy) | Hoje a API responde "Please enable R2 through the Cloudflare Dashboard". Validar: `curl -I $NEXT_PUBLIC_ORT_CDN_URL/vendor/ort/ort-wasm-simd-threaded.asyncify.wasm` → 200 com `access-control-allow-origin`
- [ ] Fase 0 | GitHub Actions | Deploy automático do Worker | Cloudflare → My Profile → API Tokens → template "Edit Cloudflare Workers" | GitHub Secret `CLOUDFLARE_API_TOKEN` (conferir se já existe; o proxy desta sessão não lê a lista de secrets) | Job "Build vinext & Deploy Cloudflare Workers" sem a mensagem "pulando deploy automático"
- [ ] Fase 0 | GitHub Actions | Valores públicos embutidos no build | Supabase → Project Settings → API | GitHub Secrets `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL` | Login funciona no domínio da Cloudflare
- [ ] Fase 0 | Cloudflare Workers | Segredos de servidor do app | ver `.env.example` | `SUPABASE_SECRET_KEY`, `STORE_TOKEN_ENCRYPTION_KEY`, `INTEGRATION_TOKEN_ENCRYPTION_KEY` (+ `_ID`), `CRON_SECRET`, `SMKON_ENV=production` via `wrangler secret put` | Painel → Prontidão: itens de Supabase e criptografia "OK"
- [ ] Fase 0 | Domínio | Domínio próprio no Worker (`smkon.com.br`, `loja.smkon.com.br`) | Cloudflare → Workers & Pages → `smkon` → Settings → Domains & Routes (o DNS precisa estar na Cloudflare) | `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_STORE_HOST` | `curl -I https://loja.smkon.com.br/` → 200 servido pelo Worker
- [ ] Fase 0 | Supabase Auth | Redirecionamento do login para o novo domínio | Supabase → Authentication → URL Configuration → Site URL e Redirect URLs | — | Confirmação de e-mail e login voltam para o domínio da Cloudflare
- [ ] Fase 0 | Vercel | Desligar os projetos antigos `smkon` e `smkonlj` (evitar deploy duplicado e custo) | Vercel → Project → Settings → Git → Disconnect, depois Pause/Delete | — | Push na `main` não gera mais deploy na Vercel
- [ ] Fase 0 | E2E | O job "Playwright · Staging" ainda espera Preview da Vercel (`VERCEL_AUTOMATION_BYPASS_SECRET`) | Decidir: apontar `E2E_BASE_URL` para uma versão de preview do Worker, ou desligar o job | GitHub Secret `E2E_BASE_URL` | Job verde ou removido conscientemente

## Loja (Agendamento 1): decisões e dados do owner, levantados no L0
- [ ] Loja | Supabase (produção) | Cadastrar e publicar produtos reais. Hoje a vitrine pública mostra o catálogo demo porque não há produto publicado ou o Supabase não responde (L0, P0-1) | Painel → Produtos (marcar "publicado na loja") | `products.is_published_in_store = true` | `curl -s https://smkon.smkonlj.workers.dev/loja/produtos \| grep -c 'demo-'` → 0 (depois do L1, o demo também some sozinho em produção)
- [ ] Loja | Política comercial | Decidir o desconto no Pix (% ou nenhum) e o parcelamento sem juros (até quantas vezes e parcela mínima). Sem isso, a loja deixa de anunciar "desconto no PIX" e "12x sem juros" (L0, P0-3/P0-4) | Decisão do owner. O Mercado Pago define quem paga os juros acima do limite | `store_settings.max_interest_free_installments`/`min_installment_cents` (migration do L1; o desconto Pix entra no L4 com a regra no checkout) | PDP, card e checkout mostram o mesmo número de parcelas e o mesmo preço Pix
- [ ] Loja | Dados legais (Decreto 7.962/2013) | Nome empresarial, CNPJ, endereço físico, e-mail e WhatsApp reais de atendimento no rodapé e nos termos. Hoje o WhatsApp padrão é o placeholder `5511999999999` | Contrato social / cartão CNPJ | `store_settings` (`support_email`, `support_whatsapp`, campos legais que entram no L2) | O rodapé mostra CNPJ e endereço, e o link do WhatsApp abre a conversa certa
- [ ] Loja | Programa de afiliados Shopee | Confirmar o texto de aviso de comissão nos "Achados Shopee" (L0, P0-6). Proposta: "Link de afiliado: a SMKON pode receber comissão" | Decisão do owner | — | Selo visível no card e na PDP de todo produto `external_affiliate`
- [ ] Loja | GitHub | Merge do PR do L1 (empilhado sobre o L0, #147): mergear o #147 primeiro, depois o do L1 | GitHub → PRs | — | CI do L1 verde (exceto o "Playwright · Build local", que já falha na `main` no login QA, fora da Loja)
- [ ] Loja | Supabase (staging → produção) | Aplicar a migration `20261206030000_store_payment_terms.sql` (colunas `max_interest_free_installments` e `min_installment_cents` em `store_settings`). Só com autorização; staging primeiro (skill `smkon-migration`) | Supabase → staging `xoyasrizivadxnpmzzno`, depois produção `hpplboyysmfcjsnjrdmw` | `store_settings.max_interest_free_installments`, `store_settings.min_installment_cents` | `select max_interest_free_installments, min_installment_cents from store_settings;` responde sem erro. Até aplicar, a loja simplesmente não anuncia "sem juros" (nada quebra)
- [ ] Loja | Mercado Pago + `store_settings` | Parcelamento sem juros: o número gravado em `max_interest_free_installments` precisa ser o mesmo configurado na conta do Mercado Pago (quem absorve os juros é a conta) | mercadopago.com.br → Seu negócio → Configurações → Parcelamento sem juros | `store_settings.max_interest_free_installments` (ex.: 6) e `min_installment_cents` (ex.: 1000). Ainda não há campo na tela de configurações da loja (escopo do Painel, Agendamento 2); até lá, só por SQL: `update store_settings set max_interest_free_installments = 6, min_installment_cents = 1000 where organization_id = '<org>';` | PDP, card, carrinho e checkout mostram "6x de R$ X sem juros" e o Checkout Pro oferece as mesmas 6x sem juros
- [ ] Loja | Cloudflare Workers | Não ligar o catálogo de demonstração em produção. `STORE_DEMO_CATALOG` só existe para preview/local (no `next dev` ele já liga sozinho) | — | variável `STORE_DEMO_CATALOG` ausente (ou `0`) no Worker `smkon` | `curl -s https://smkon.smkonlj.workers.dev/loja/produtos \| grep -c 'Demonstração'` → 0

## IA e agentes
- [ ] Fase 0 | Google AI Studio | Gemini direto para agentes e IA dos módulos (único modo suportado na Cloudflare, ADR-005) | aistudio.google.com → Get API key | secret `GEMINI_API_KEY`, `AGENT_MODEL`, `AGENT_MONTHLY_BUDGET_USD` | Painel → Prontidão → modelo "OK"; worker de agentes roda no Cron sem `budget_not_configured`
- [ ] Fase 0 | Worker de agentes | Ligar o cron diário dos agentes | — | secret `AGENT_EXECUTOR_ENABLED=true` (+ `CRON_SECRET` com 32+ caracteres) | Workers Observability mostra o `scheduled` das 11:17 UTC sem erro

## Loja (Agendamento 1)
- [ ] Loja | Mercado Pago | PIX, cartão (Checkout Pro), boleto | mercadopago.com.br/developers → Suas integrações → Credenciais de produção; Webhooks → URL `https://<domínio>/api/webhooks/mercado-pago` | secrets `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_PUBLIC_KEY`, `MERCADO_PAGO_WEBHOOK_SECRET` (ou tela Integrações) | Pedido de teste com PIX muda para "pago" sozinho
- [ ] Loja | Melhor Envio | Cálculo de frete por CEP | melhorenvio.com.br → Integrações → Permissões de acesso → gerar token | secret `MELHOR_ENVIO_TOKEN`, `MELHOR_ENVIO_SANDBOX=false` | Calculadora de frete da PDP mostra PAC/SEDEX com prazo
- [ ] Loja | Stripe (opcional) | Cartão internacional | dashboard.stripe.com → Developers → API keys; Webhooks | secrets `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Pagamento de teste conclui e o webhook marca o pedido

## Painel (Agendamento 2)
- [ ] Painel | Mercado Livre | Sincronizar pedidos e catálogo | developers.mercadolivre.com.br → criar app; redirect `https://<domínio>/api/integrations/mercado-livre/oauth/callback` | secrets `MERCADO_LIVRE_CLIENT_ID`, `MERCADO_LIVRE_CLIENT_SECRET`, `MERCADO_LIVRE_REDIRECT_URI` | Integrações → Mercado Livre → "Conectado"
- [ ] Painel | Metricool | Fila de publicação nas redes (credencial por workspace) | app.metricool.com → Account → API | tela Integrações → Metricool | "Testar conexão" verde
- [ ] Painel | Kiwify (desligado por padrão) | Webhook de vendas | Kiwify → Apps → Webhooks | `KIWIFY_WEBHOOK_SECRET`, `KIWIFY_WEBHOOK_ENABLED=true` (só depois de confirmar o esquema de assinatura) | Evento de teste registrado

## Content Studio (Agendamento 3)
- (nenhuma ainda além do R2 acima; o Studio é custo zero e roda no navegador)

---

## Concluídas
- [x] Fase 0 | Agendamentos | Pausar "Relatório da manhã" e "Auditoria semanal" (autorizado e feito em 05/12/2026)
