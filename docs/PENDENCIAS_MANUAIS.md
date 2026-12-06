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
- [ ] Loja | Política comercial | Decidir o desconto no Pix (% ou nenhum) e o parcelamento sem juros (até quantas vezes e parcela mínima). Sem isso, a loja deixa de anunciar "desconto no PIX" e "12x sem juros" (L0, P0-3/P0-4) | Decisão do owner. O Mercado Pago define quem paga os juros acima do limite | Tela de configurações da loja (`store_settings`, campos que entram no L1) | PDP, card e checkout mostram o mesmo número de parcelas e o mesmo preço Pix
- [ ] Loja | Dados legais (Decreto 7.962/2013) | Nome empresarial, CNPJ, endereço físico, e-mail e WhatsApp reais de atendimento no rodapé e nos termos. Hoje o WhatsApp padrão é o placeholder `5511999999999` | Contrato social / cartão CNPJ | `store_settings` (`support_email`, `support_whatsapp`, campos legais que entram no L2) | O rodapé mostra CNPJ e endereço, e o link do WhatsApp abre a conversa certa
- [ ] Loja | Programa de afiliados Shopee | Confirmar o texto de aviso de comissão nos "Achados Shopee" (L0, P0-6). Proposta: "Link de afiliado: a SMKON pode receber comissão" | Decisão do owner | — | Selo visível no card e na PDP de todo produto `external_affiliate`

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
- [ ] Painel | Supabase (staging `xoyasrizivadxnpmzzno`, só leitura) | Confirmar o schema real de `store_orders` e `store_shipment_events` (divergência D1 do inventário A0: a migration usa `total_cents`/`pending_payment`, o admin usa `total_amount_cents`/`awaiting_payment`) antes do marco A0.1 | Autorizar, no prompt da frente ou em mensagem, uma consulta somente leitura ao `information_schema` de staging (nesta rodada foi bloqueada sem autorização) — ou rodar você mesmo no SQL Editor: `select table_name, column_name, data_type from information_schema.columns where table_schema='public' and table_name in ('store_orders','store_shipment_events') order by 1, ordinal_position;` | — | Colar o resultado no PR do A0 ou autorizar; a rodada A0.1 alinha o código ao que existir de fato
- [ ] Painel | Supabase Auth (staging) + GitHub Actions | Conta QA do E2E: o job "Playwright · Build local" falha na `main` e nos PRs porque o login com `E2E_EMAIL`/`E2E_PASSWORD` volta "E-mail ou senha inválidos." (artefato `smkon-e2e-local-507`, 05/12/2026). Sem ele nenhuma rodada valida telas logadas | Supabase staging → Authentication → Users: conferir se a conta QA existe e confirmar/redefinir a senha | GitHub Secrets `E2E_EMAIL`, `E2E_PASSWORD` (iguais aos de staging) | Job "Playwright · Build local" verde; `tests/e2e/auth.setup.mjs` chega em `/painel`
- [ ] Painel | Kiwify (desligado por padrão) | Webhook de vendas | Kiwify → Apps → Webhooks | `KIWIFY_WEBHOOK_SECRET`, `KIWIFY_WEBHOOK_ENABLED=true` (só depois de confirmar o esquema de assinatura) | Evento de teste registrado

## Content Studio (Agendamento 3)
- [ ] Studio | Cloudflare R2 (mesmo bucket `smkon-studio-assets` da linha da Fase 0) | A partir do M2: servir do próprio domínio o WASM WebGPU do ONNX Runtime (28,2 MiB) e modelos acima de 25 MiB (BiRefNet lite fp16 109 MiB, LaMa int4/int8 35 MiB); sem isso o Studio baixa do CDN do Hugging Face/jsDelivr, que funciona mas depende de terceiro | mesmo passo da linha R2 da Fase 0 (camada grátis) | GitHub Secret `NEXT_PUBLIC_ORT_CDN_URL` | `curl -I $NEXT_PUBLIC_ORT_CDN_URL/vendor/ort/ort-wasm-simd-threaded.jsep.wasm` → 200 com `access-control-allow-origin`
- [ ] Studio | Motor de render (M1) | Confirmar a meta de 60 fps arrastando 50 camadas em hardware real (a rodada agendada não tem GPU; mediu 46 quadros/s em software) | Abrir `/studio/motor` no notebook de trabalho (Chrome e Safari), "Cena de carga" com 50 camadas | Tela `/studio/motor` → "Medir arrasto (5 s)" | Tabela de medições mostra FPS ≥ 60 e p95 ≤ 16,7 ms; se ficar abaixo, mandar a linha da tabela (FPS, GPU p50/p95, resolução mínima) para a próxima rodada
- [ ] Studio | Firefox | Conferir o motor no Firefox (o headless do contêiner não tem WebGL) | Abrir `/studio/motor` no Firefox atual | Tela `/studio/motor` | Selo verde "WebGL2" + exportar 4K PNG sem erro
- [ ] Studio | Editor PRO (M2) | Confirmar fluidez do workspace em hardware real (a rodada agendada mede em software: pan 44–51, arrasto 50–53, zoom 26–33 quadros/s com 50 camadas) | Abrir `/studio/editor` no notebook de trabalho (Chrome e Safari) → Projetos → "Cena de carga (50 camadas)" | Barra de status do editor ("N quadros/s · Worker") | Pan (Espaço + arrastar), zoom (Ctrl + roda / pinça) e arrastar camada mantêm ≥ 55 quadros/s; se não, anotar os números e o navegador para a próxima rodada
- [ ] Studio | Safari e Firefox | Conferir o editor nos dois (o contêiner só tem o Chromium do Playwright) | Abrir `/studio/editor` | Tela `/studio/editor` | Pinça do trackpad aproxima no cursor, ⌘K abre a paleta, ⌘Z desfaz, recarregar a página reabre o projeto
- [ ] Studio | GitHub | Merge empilhado: #146 (S0) → #150 (M1) → #151 (M2) → PR do M2.2 (`feature/studio-m2-2-nuvem`), nessa ordem | GitHub → PRs | — | CI verde em cada um; depois do merge do anterior, trocar a base do seguinte para `main`
- [ ] Studio | Supabase (staging `xoyasrizivadxnpmzzno`, depois produção `hpplboyysmfcjsnjrdmw`) | Projetos do Editor PRO na nuvem (M2.2): tabelas `studio_projects`/`studio_project_versions` e funções `studio_save_project`, `studio_save_version`, `studio_archive_project` | Autorizar numa conversa a aplicação da migration `supabase/migrations/20261206120000_studio_projects.sql` (skill `smkon-migration`: staging primeiro, depois produção), só depois do merge do PR do M2.2 | — (nenhuma variável nova) | Em `/studio/editor` logado como owner/admin/analyst: o indicador da barra passa a "Salvo na nuvem · hh:mm" alguns segundos depois de editar; Projetos → "Na nuvem" lista o projeto; abrir o mesmo projeto em outro navegador e editar nos dois mostra o painel de conflito
- [ ] Studio | Agendamento 3 (configuração da tarefa agendada) | Permitir ler repositórios públicos de referência no GitHub (MiniPaint, OpenCut, OmniClip etc.) para conferir licença na fonte; hoje a sessão agendada só acessa `smklj/smkon` | claude.ai → recriar a tarefa agendada numa conversa que adicione os repositórios de referência | — | Rodada seguinte consegue `GET /repos/<dono>/<repo>` sem "access is not enabled"

---

## Concluídas
- [x] Fase 0 | Agendamentos | Pausar "Relatório da manhã" e "Auditoria semanal" (autorizado e feito em 05/12/2026)
