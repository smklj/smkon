# CONTENT_STUDIO_STATUS.md — Status e Mapa Técnico (Fase 0)

> Gerado por inspeção real de `src/lib/studio/` e `src/app/(app)/studio/`.
> **Data:** 2026-12-19 | **Branch:** `main`

## 1. O que Já Existe no Repositório
- **Documento & Schema:** `src/lib/studio/document/` (`schema.ts`, `types.ts`, `tree.ts`, `locks.ts`, `migrate.ts`).
- **Histórico (Command Pattern):** `src/lib/studio/commands/` (`commands.ts`, `history.ts`).
- **Compositor WebGL2:** `src/lib/studio/render/` (`webgl2/compositor.ts`, `shaders.ts`, `blend.ts`, `color.ts`, `affine.ts`, `backend.ts`, `engine.ts`, `frame.ts`, `plan.ts`, `rasterize.ts`, `reference.ts`, `stress.ts`, `tiles.ts`).
- **Mídia & Cloud:** `src/lib/studio/media/` (`assets.ts`, `cache.ts`, `service.ts`, `types.ts`) e `src/lib/studio/cloud/` (`locks.ts`, `schema.ts`, `service.ts`, `status.ts`, `sync.ts`, `types.ts`).
- **Rotas:** `src/app/(app)/studio/` (`page.tsx`, `studio-client.tsx`, `editor/`, `motor/`, `referencias/`).
- **Dependências já instaladas (licenças comerciais seguras):** `@huggingface/transformers` (`4.3.2`), `mediabunny` (`1.66.5`), `gsap` (`^3.15.1`).

## 2. Tabela de Sub-Fases
| Sub-Fase | Descrição | Status |
|---|---|---|
| **Fase 0** | Auditoria, mapa de arquivos e documentação de status | `[x]` Concluído |
| **Fase 1A** | Compositor WebGL2 Ping-Pong & 27 Blend Modes | `[~]` Base já existe em `src/lib/studio/render/` (pendente validação completa dos 27 modos) |
| **Fase 1B** | Viewport interativo, máscaras SDF e exportação de imagem | `[ ]` Pendente |
| **Fase 2A** | Color Grading Uber-Shader, 3D LUTs `.cube` e Video Scopes | `[ ]` Pendente |
| **Fase 2B** | Layer Styles, filtros FX, pincéis, seleção e retoque | `[ ]` Pendente |
| **Fase 3A–3B** | Motor tipográfico, carrosséis, Brand Kit, Live Data Binding & Compliance | `[ ]` Pendente |
| **Fase 4A–4C** | Motor de vídeo WebCodecs/MediaBunny, proxies OPFS, keyframes, chroma key e exportação | `[ ]` Pendente |
| **Fase 5A–5B** | Motor de áudio Web Audio API, mixagem, Beat Sync e Voiceover | `[ ]` Pendente |
| **Fase 6A–6B** | IA local WebGPU/WASM (RMBG, Whisper, segmentação, auto-reframe) | `[ ]` Pendente |
| **Fase 7A–7B** | Quick Actions 1-clique, Co-Piloto IA (`Ctrl+K`) e Matriz A/B | `[ ]` Pendente |

## 3. Próxima Sub-Fase Exata
Auditar os 27 blend modes e testes de cleanup em `src/lib/studio/render/webgl2/compositor.ts` (Fase 1A) e implementar o sanitizador SVG + `ShortcutManager` (Focus Trap) se ainda não estiverem presentes.
