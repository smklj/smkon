---
name: smkon-entrega
description: Leva uma tarefa do SMKON do diagnóstico ao PR pronto para revisão. Use ao começar qualquer feature, correção ou etapa de fase (F5, Fábrica R1–R8) no repositório smklj/smkon.
---

# Entrega de uma tarefa no SMKON

## 1. Diagnóstico (antes de escrever código)
- `git fetch --depth=50 origin main` e `git log --oneline origin/main -10`: o que entrou desde a última vez.
- PRs abertos: `gh api "repos/smklj/smkon/pulls?state=open" --jq '.[] | "#\(.number) \(.head.ref) \(.title)"'`. Não duplique trabalho de um PR aberto; se depender dele, empilhe (base = branch dele) e diga isso no PR.
- Leia o código que já resolve parte do problema (`src/lib/<domínio>/`) e o doc da fase em `docs/`.
- Se tocar em Next.js, leia o guia correspondente em `node_modules/next/dist/docs/`.

## 2. Causa raiz e plano
- Bug: reproduza com um teste que falha antes de corrigir.
- Feature: liste arquivos, operações, regras de verificação e testes. Reaproveite operações, travas e validações existentes.

## 3. Implementação
- Branch nova a partir da `main` atualizada (ou da branch de que depende).
- Regras de negócio puras em `src/lib/`, testáveis sem rede e sem banco (dependências injetadas).
- Interface: escura, minimalista, feedback de carregamento, sucesso e erro, acessível.
- Migration: siga a skill `smkon-migration`. Nunca aplique remoto sem autorização.

## 4. Verificação
Rode a skill `smkon-verificacao`. Só diga "pronto" com tudo verde e resultados copiados da saída real.

## 5. PR
- Commit com mensagem em português e o trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `git -c push.negotiate=true push -u origin <branch>`.
- Abra via `gh api repos/smklj/smkon/pulls -f title=... -f head=<branch> -f base=main -f body=...`.
- Corpo: o que entra, regras, testes com resultados reais, decisões tomadas, pendências do owner, próxima etapa. Termine dizendo que o merge precisa de autorização do owner.
- Acompanhe o CI até terminar (`gh api repos/smklj/smkon/commits/<sha>/check-runs`) e corrija falhas pela causa raiz.

## 6. Relatório ao owner
Curto, em português: o que mudou, arquivos, testes com resultados reais, problemas, pendências, próxima etapa.
