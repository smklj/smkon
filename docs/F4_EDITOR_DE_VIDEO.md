# F4 — Editor de vídeo próprio

Decisão do dono: o editor de vídeo é próprio, sem SDK licenciado e sem Remotion.
A prévia, a edição e a exportação rodam no navegador. Nenhum vídeo passa por servidor para renderizar.

## O que entrou

- **Documento de vídeo** (`kind: "video"` no SceneDocument v1). Ele tem uma página de sobreposição e um bloco `video`:
  - `duration` vai até 180 s;
  - `clips` são clipes da biblioteca, sem sobreposição;
  - `captions` são opcionais: legenda por palavra, com início e fim.
  - Camadas podem ter `time {start, end}`, permitido só em vídeo.
- **Modelo "SMKON Reels"** (`smkon-reels`):
  - gancho nos 3 primeiros segundos;
  - chamada final nos 3 últimos;
  - logo travado;
  - legenda no terço inferior.
  - Mudar a duração ou o formato reconstrói a sobreposição.
- **Aba "Vídeo" no Studio**: escolher vídeos da biblioteca em ordem, formato, estilo de legenda, gancho, chamada e roteiro, e depois o botão "Montar vídeo".
- **Editor de vídeo**:
  - prévia em canvas;
  - Tocar/Pausar e posição;
  - linha do tempo com três trilhas: vídeo, legenda e textos;
  - cortar no cursor, mover e remover clipe com ripple;
  - ajustar início no arquivo, duração, volume e encaixe;
  - editar texto e tempo de cada palavra;
  - desfazer e refazer;
  - salvar na peça (nova versão).
- **Exportação MP4 1080×1920** (ou o formato escolhido) via WebCodecs + Mediabunny (MPL-2.0, carregado só no cliente):
  - 30 fps;
  - áudio dos clipes mixado em 48 kHz;
  - H.264 + AAC quando o navegador codifica, com VP9/Opus como alternativa;
  - o aviso diz qual codec falta para publicar.
- **Legenda a partir do roteiro**: o tempo é distribuído pelo tamanho das palavras e é editável.
  - Transcrição automática ficou fora: tem custo por minuto e depende de decisão do dono.
- **Fila de publicação**: `publication_scene_media_check` agora cobre clipes de vídeo além das imagens.
  - Bloqueia mídia fora do workspace, de tipo errado, arquivada ou sem licença comercial válida na data.

## Banco

Migration `20261128120000_scene_video.sql` — **ainda não aplicada em nenhum ambiente remoto.**

- `content_items_scene_shape` aceita `video` e exige o bloco `video` só nesse tipo.
- `publication_scene_media_check` valida imagens e clipes.

## Testes

- Unitários: `tests/unit/scene-video.test.ts`.
- Banco: `supabase/tests/022_scene_video.test.sql`, com 019 e 020 ajustados.
- E2E: o caso de vídeo em `tests/e2e/studio.spec.mjs`. Ele envia um clipe VP9/Opus real com licença, monta 2 clipes com legenda, corta e desfaz, toca, exporta o MP4, salva na peça e reabre.
  - A fixture fica em `tests/e2e/assets/clip-vp9.mp4` (2 s, 58 KB).

## Limites conhecidos

- O Chromium do Playwright não codifica AAC. No CI o MP4 sai com Opus; o Chrome e o Edge geram AAC.
- O WebCodecs é obrigatório para exportar. Sem ele, o editor mostra um aviso em português.
- Ainda não há transições, música de fundo nem transcrição automática.
