# Content Studio PRO — M2.2: projetos do Editor PRO na nuvem

Complemento do M2 (workspace profissional) no plano "Studio PRO" (Agendamento 3). Entregue em 06/12/2026 na branch `feature/studio-m2-2-nuvem`, **empilhada sobre o M2** (`feature/studio-m2-workspace`, PR #151), que está sobre o M1 (#150) e o S0 (#146).

O M2 deixou autosave e versões só no IndexedDB do navegador. O M2.2 liga o editor à nuvem do workspace, mantendo o modelo **local primeiro**: tudo continua gravando no navegador em ~5–8 ms e uma fila envia para o Supabase em segundo plano.

## O que existe agora

| Peça | Arquivo | Onde roda |
|---|---|---|
| Tabelas `studio_projects` e `studio_project_versions` com RLS por organização; gravação só por funções (`studio_save_project`, `studio_save_version`, `studio_archive_project`) | `supabase/migrations/20261206120000_studio_projects.sql` | banco (migration **só em arquivo**) |
| Teste SQL: 49 verificações (forma, papéis, isolamento, concorrência, taxa, limites, arquivamento, anon, auditoria) | `supabase/tests/024_studio_projects.test.sql` | `npm run test:db` |
| Contratos da nuvem (`CloudApi`, códigos de recusa, papéis) | `src/lib/studio/cloud/types.ts` | puro |
| Entrada revalidada no servidor (documento por `parseStudioJson` → texto canônico ≤ 256 KiB, guias, uuid, nome) e tradução dos erros do banco | `src/lib/studio/cloud/schema.ts` | puro |
| Serviço do servidor (listar, abrir, gravar com travas de marca, versões, arquivar) | `src/lib/studio/cloud/service.ts` | servidor |
| Server Actions (sessão, workspace ativo e papel lidos de novo a cada chamada) | `src/app/(app)/studio/editor/actions.ts` | servidor |
| Fila de sincronização (debounce, concorrência otimista, conflito, caixa de saída de versões, espera crescente, parada com motivo) | `src/lib/studio/cloud/sync.ts` | puro (dependências injetadas) |
| Texto do indicador de nuvem | `src/lib/studio/cloud/status.ts` | puro |
| IndexedDB v2: `rev` por projeto, vínculo com a nuvem, `uid` nas versões, caixa de saída `outbox` (migração automática do banco local do M2) | `src/lib/studio/workspace/storage.ts` | navegador |
| Indicador na barra, painel de conflito, aba "Na nuvem", selos e marcas de versão | `CloudParts.tsx`, `ProjectsDialog.tsx`, `panels.tsx`, `StudioWorkspace.tsx`, `15-studio-workspace.css` | navegador (`dynamic(ssr:false)`) |
| Nuvem em memória com as mesmas regras do banco — **só testes** | `tests/support/memory-cloud.ts` | testes e harness |

## Como funciona para quem usa

- **Abrir/criar projeto** com sessão: ele sobe sozinho para a nuvem do workspace. O indicador na barra mostra o estado: "Nuvem: na fila", "Enviando para a nuvem…", **"Salvo na nuvem · hh:mm"**, "Nuvem: aguardando conexão", "Conflito com a nuvem" ou "Nuvem pausada" (com o motivo e "Tentar de novo"). Em 390 px vira só o ponto colorido (o texto fica no título e para leitor de tela).
- **Edição**: grava no navegador 0,8 s depois da mudança (M2) e envia à nuvem 2,5 s depois da última gravação (rajadas viram um envio). Trocar de projeto ou esconder a aba envia na hora.
- **Sem internet ou servidor fora**: nada se perde. A fila é o próprio IndexedDB (`rev` ≠ `syncedRev`); tenta de novo com espera de 2 s, 4 s, 8 s… até 60 s, e envia tudo quando o navegador avisa que a conexão voltou (também ao recarregar a página).
- **Conflito** (outra aba/dispositivo gravou antes, detectado pela versão): um painel sobre a área de trabalho bloqueia a edição sem esconder o documento; "Minha" / "Da nuvem" alterna o canvas entre as duas. Escolhas:
  - **Manter a minha** — a da nuvem vira versão "conflito" (dá para restaurar) e a minha é gravada sobre ela;
  - **Usar a da nuvem** — a minha vira versão "conflito"; o documento troca como passo do histórico (Ctrl+Z volta);
  - **Manter as duas** — a minha vira projeto novo "(minha cópia)" (também na nuvem) e este abre a da nuvem.
- **Versão nova de outro membro** sem nada pendente aqui: entra sozinha ao abrir o projeto ou voltar para a aba ("Projeto atualizado com a versão N da nuvem. Ctrl+Z volta.").
- **Projetos → Na nuvem**: lista os projetos do workspace (nome, tamanho, versão, quando e se foi você). Abrir baixa para o navegador. **Arquivar** (owner/admin, ou analyst no que criou) tira da lista de todos; as versões ficam guardadas. "Neste navegador" ganhou selos: "na nuvem · vN", "na fila da nuvem", "só neste navegador", "de outro workspace".
- **Versões**: manual, automática, restauração e conflito sobem com o mesmo `uid` (reenvio é idempotente). O painel junta navegador + nuvem e marca "aqui e na nuvem", "na nuvem", "aqui · na fila da nuvem". Restaurar uma versão que só está na nuvem baixa e restaura.
- **viewer**: lê a lista da nuvem e abre projetos; edições ficam só no navegador (o indicador explica).

## Regras (onde cada uma é garantida)

| Regra | Banco | Servidor (app) | Editor |
|---|---|---|---|
| Ler: membro do workspace | RLS | consulta filtrada pelo workspace ativo | — |
| Gravar: owner/admin/analyst | função (`publication_member_role`) | `canWriteCloud` | indicador "Só neste navegador" |
| Organização e autoria | vêm de `auth.uid()` e da linha do projeto | workspace ativo da sessão (o do navegador só confere: diferente = "outro_workspace") | — |
| Documento | forma mínima v2, 1–10 páginas, ≤ 8192 px, ≤ 384 KiB | `parseStudioDocument` completo + texto canônico ≤ 256 KiB | mesmo validador |
| Travas de marca | camadas/grupos `locked: "brand"` iguais aos da nuvem para quem não é owner/admin (`studio_brand_nodes`), mesmo chamando a função direto | `assertStudioLocksRespected` completo (marca + trava de posição) contra o documento **que está na nuvem** | o mesmo, a cada comando (M2) |
| Concorrência | versão otimista (`studio_version_conflict`); criação serializada por workspace (`pg_advisory_xact_lock`) | conflito devolvido antes de comparar travas | linhagem por aba (`TabLineage`): duas abas do mesmo navegador geram conflito em vez de sobrescrever; painel de conflito |
| Taxa e limites | 60 gravações/min/projeto, 60 projetos novos/h e 1000 ativos por workspace, 120 versões/h/projeto (contadores na linha) | Next: 1 MB por ação | debounce de 2,5 s |
| Histórico | versões com limpeza por tipo (manual 50, auto 30, restauração 10, conflito 10) | — | mesma política no IndexedDB |
| Auditoria | criação e arquivamento no `audit_log` (autosave não: as versões são o histórico) | erros inesperados no log | — |

O projeto do Studio **não** entra na fila de publicação nem no `content_hash` (aprovação intocada): é rascunho de trabalho.

## Testes e medições (06/12/2026, saída real)

- `npm run test:db` → 36 arquivos ok; `024_studio_projects.test.sql` com 49 verificações (inclui a trava de marca no banco) (Postgres 16 local descartável; o CI usa o mesmo script).
- `npm run test:unit` → 701 testes, 0 falhas; `tests/unit/studio-cloud.test.ts` com 18 testes (5 deles reproduzem os achados da revisão: duas abas, conflito escondido, parada passageira, "manter a minha" × marca, linhagem) (entrada, erros, travas, rótulos, junção de versões e a fila contra a nuvem em memória: rajada, offline com espera crescente, `resumeAll`, conflito + "manter a minha", "usar a da nuvem" sem reenvio, versão remota ao voltar para a aba, caixa de saída idempotente, viewer/outro workspace/arquivado, gravação durante o envio).
- `node tests/gpu/workspace.mjs` → **34/34** no Chromium 158 (23 do M2 + 11 da nuvem com a nuvem em memória: sobe sozinho, edição → nova versão, Ctrl+S → "aqui e na nuvem", `context.setOffline` → fila → volta, servidor fora → nova tentativa, conflito com comparação no canvas + "Manter a minha", "Usar a da nuvem", versão de outro membro ao voltar para a aba, aba "Na nuvem" + selo, viewer sem gravação, 390 px sem rolagem horizontal).
- `npm run test:gpu` → 72/72 imagens douradas (motor intocado).

| Medição | Resultado |
|---|---|
| Edição → nova versão na nuvem (harness, inclui o debounce de 2,5 s) | ~3,4 s |
| Autosave local (inalterado) | 5–8 ms |
| Chunk do editor | só cliente (`dynamic(ssr:false)`); Worker da Cloudflare 0,91 MB gzip (`check:worker` OK) |

A latência real da nuvem depende do Supabase de staging/produção e só pode ser medida depois de aplicar a migration (pendência do owner).

## Compatibilidade

| Navegador | Situação |
|---|---|
| Chrome / Edge | 34/34 verificações |
| Safari, Firefox | Não verificados nesta rodada (o contêiner só tem o Chromium do Playwright). Nada do M2.2 usa API específica: IndexedDB, eventos `online`/`offline` e `visibilitychange` existem nos dois |

## Decisões desta rodada

- **Local primeiro, nuvem como espelho com versão otimista** (ADR-011): a fila é o próprio IndexedDB, então offline, recarga e fechamento da aba não perdem nada; o servidor nunca aceita gravar por cima de versão que o editor não viu.
- **Escrita só por funções security definer** (sem grant de insert/update): papel, organização, versão, taxa e limites ficam num lugar só, testados em SQL.
- **analyst grava** projetos do Studio (rascunho; travas de marca seguem valendo); **viewer só lê**. Publicar continua exigindo aprovação do `content_hash`.
- **Travas na nuvem comparam com o que está na nuvem**; criar projeto (base 0) a partir de template oficial é livre, como abrir um template no editor. A marca também é conferida dentro da função do banco (defesa em profundidade, achado da revisão): chamar a função direto não altera marca. A trava de **posição** fica só na Server Action e no editor (mesmo nível do v1).
- **Duas abas do mesmo navegador** (achado bloqueante da revisão independente): o IndexedDB é compartilhado, então cada aba guarda a linhagem do próprio documento (`TabLineage`: revs que ela gravou e a versão da nuvem de onde veio). Se outra aba gravou no meio, a gravação desta volta a base para a versão que ela conhecia e o envio vira conflito, em vez de sobrescrever.
- **Paradas**: só "arquivado" e "não encontrado" ficam gravadas no IndexedDB; sessão expirada, migration ausente, workspace trocado, travas e permissão valem até recarregar ou "Tentar de novo". Conflito ou parada de um projeto deixado de lado reaparece ao reabri-lo.
- **"Manter a minha" recusada pela marca** (admin mudou a marca na nuvem): o painel volta com o motivo e as saídas "Usar a da nuvem" / "Manter as duas".
- **Conflito resolvido pelo usuário vendo as duas no canvas**, sem merge automático (documento de design não tem merge seguro); a versão que sai fica no histórico.
- **Mídia da biblioteca (`media_assets`) nas camadas de imagem ficou para o M2.3**: exige resolver URLs assinadas com COEP, cache de bitmaps no motor e um seletor de mídia; entregar pela metade violaria a regra "nenhuma ferramenta pela metade".

## Limites conscientes

- Migration aplicada só com autorização do owner (staging → produção, skill `smkon-migration`). Até lá, em staging/produção o banco responde "tabela/função inexistente" (PostgREST `PGRST205`/`PGRST202`): o editor mostra "Nuvem pausada — a nuvem do Studio ainda não está ativa neste ambiente" e continua 100% funcional no navegador (a fila não fica tentando; testado em `classifyDbError`).
- Sem presença em tempo real (quem está editando agora) nem edição simultânea: fora do escopo do M2; o conflito por versão cobre o caso de duas abas/dispositivos.
- Projetos arquivados não voltam pela interface (as linhas e versões ficam no banco).

## Capturas (harness, Chromium 158)

- `docs/studio/m2-2/conflito-1440.jpg` — painel de conflito com "Da nuvem" no canvas
- `docs/studio/m2-2/na-nuvem-1440.jpg` — aba "Na nuvem", versões marcadas e aviso de versão de outro membro
- `docs/studio/m2-2/offline-1440.jpg` — indicador "Nuvem: aguardando conexão"
- `docs/studio/m2-2/nuvem-390.jpg` — 390 px com o indicador compacto
