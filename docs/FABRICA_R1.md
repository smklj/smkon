# Fábrica de Reels — R1: referências por link

Primeira etapa da Fábrica automática de Reels (plano decidido pelo owner em 28/11/2026).

## O que faz
Em **Content Studio → Referências** (`/studio/referencias`), o owner ou admin cola o link de um vídeo ou anúncio de outro criador. O SMKON guarda:

| Campo | De onde vem |
|---|---|
| Link canônico | O link colado, normalizado: https, sem rastreadores (`utm_*`, `igsh`, `si`, `sp_atk`…), sem fragmento. É a chave contra duplicidade. |
| Plataforma e identificador | Pelo host oficial: TikTok, Instagram, YouTube Shorts, Shopee, Mercado Livre. |
| Título, autor, provedor | **oEmbed oficial** (TikTok e YouTube, públicos e grátis). Sem oEmbed: o que for digitado; o autor também sai do `@` que já está no link (TikTok e Instagram). |
| Produto ligado | Opcional, só produtos do mesmo workspace. |
| Gancho, estrutura, observações | Digitados com as palavras do owner. |
| Padrões de gancho | Por regra (sem modelo): achado, preço, pergunta, lista, review, comparação, tutorial, antes e depois, urgência, prova social. Servem de entrada para o roteiro automático (R2). |

Toda referência aparece com o selo **"Referência: não usar como mídia"**.

## Regras que o código garante
- **Só referência.** A coluna `usage` só aceita `reference_only` e o cliente não tem permissão de escrevê-la. Não existe ligação entre `creator_references` e `media_assets`/`content_items`: a referência não tem como virar mídia de uma peça.
- **Nada de terceiros é baixado.** O servidor nunca acessa o link colado. Ele só chama o host fixo do oEmbed (`www.tiktok.com/oembed`, `www.youtube.com/oembed`), sem seguir redirecionamento, com tempo limite de 4 s e corpo de até 64 KB. Miniatura e HTML de incorporação devolvidos pelo provedor são descartados.
- **Custo zero.** Nenhuma chave, nenhum serviço contratado. Instagram exige token de app da Meta para oEmbed: fica com dados digitados.
- **Permissões.** Membros leem; owner/admin salvam, editam notas e arquivam (RLS + grant por coluna). Link, título e autor não mudam depois de salvos. Sem delete: arquivar (`archive_creator_reference`). Arquivada não muda mais; o mesmo link pode ser salvo de novo.
- **Integridade no banco.** Host precisa ser da plataforma declarada (domínio parecido não passa); oEmbed exige data de leitura; tags numa lista fechada; produto de outro workspace é recusado; produto apagado só desliga o vínculo.
- **Limites.** 60 referências novas por hora e 2000 ativas por workspace (`reference_limit_reached`).
- **Auditoria.** Inserções e mudanças entram em `audit_log`.

## Arquivos
- `supabase/migrations/20261129044100_creator_references.sql` e `supabase/tests/023_creator_references.test.sql`
- `src/lib/references/`: `types.ts`, `platform.ts` (link), `hooks.ts` (regras de gancho), `oembed.ts`, `schema.ts`, `build.ts`, `repository.ts`, `service.ts`
- `src/app/(app)/studio/referencias/` (página e Server Actions) e `src/components/references/ReferenceForms.tsx`
- Link "Referências" no cabeçalho do Studio; mensagens de erro em `src/lib/http/errors.ts`; tipos em `src/lib/supabase/database.types.ts`
- Testes: `tests/unit/references.test.ts`, `tests/e2e/references.spec.mjs`

## Verificado de verdade (28/11/2026)
- oEmbed do YouTube pelo módulo novo: devolveu título e autor do vídeo de teste.
- oEmbed do TikTok, a partir do ambiente da sessão: respondeu 200 só com o player (sem `title` nem `author_name`) para três vídeos públicos. O código trata isso como "sem metadados" e usa o `@` do link e os campos digitados. Vale conferir na Vercel depois da migration.
- Staging sem a tabela devolve `PGRST205`; a tela mostra o aviso de migration pendente em vez de erro.

## Revisão independente (subagente revisor-smkon)
Sem bloqueio de merge. Corrigido nesta branch: produto ligado se perdia ao salvar notas quando fora da lista; data exibida em UTC (agora no fuso de Brasília); host com `_` e link canônico longo agora recusados no app como no banco; `author_url` só em domínio oficial (constraint); mesmo vídeo com outro formato de link (mesmo id) não duplica.
Limites conhecidos, aceitos por ora:
- link curto do TikTok (`vm.`, `vt.`, `/t/`) e link completo do mesmo vídeo entram como duas referências (resolver exigiria seguir o redirecionamento do link do usuário);
- `metadata_source = 'oembed'` não é provado pelo banco: um owner/admin chamando a API direto poderia gravar dados "do oEmbed" falsos;
- o limite de 60/hora usa contagem sem trava (inserts simultâneos podem passar um pouco);
- quando o oEmbed responde, título e autor digitados são ignorados.

## Pendências do owner
- Aplicar a migration `20261129044100_creator_references.sql` em **staging** e depois em **produção** (não aplicada por esta sessão). Até lá, a tela mostra o aviso e o E2E de gravação fica *skipped*.

## Próxima etapa
**R2 — roteiro automático** no modelo `smkon-reels` a partir do produto, da evidência de preço (≤ 7 dias) e dos padrões de gancho destas referências.
