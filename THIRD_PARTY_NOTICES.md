# Avisos de terceiros

Código e arquivos de terceiros distribuídos pelo SMKON (no pacote do navegador ou em `public/`). Regra do projeto para **código copiado**: só licenças permissivas (MIT, Apache, BSD); AGPL e Elastic nunca. Dependências usadas sem modificação podem ter copyleft fraco por arquivo (MPL-2.0), que não se estende ao código do SMKON.

| Componente | Versão | Licença | Onde entra |
|---|---|---|---|
| Transformers.js (`@huggingface/transformers`), Hugging Face | 4.3.2 | Apache-2.0 | Worker da legenda automática (Fábrica R3), empacotado no build. Licença: `node_modules/@huggingface/transformers/LICENSE`. |
| ONNX Runtime Web (`onnxruntime-web`), Microsoft | 1.31.0-dev.20260914-8d85527a0 (build de desenvolvimento fixado pelo Transformers.js 4.3.2) | MIT | Runtime WASM copiado para `public/vendor/ort/` no build (`scripts/copy-ort-wasm.mjs`). Licença MIT (Copyright (c) Microsoft Corporation, projeto microsoft/onnxruntime), declarada no `package.json` do pacote; o script grava o aviso em `public/vendor/ort/VERSION`. |
| Mediabunny | 1.66.5 | MPL-2.0 | Leitura e gravação de vídeo no navegador (F4), sem modificação. |

## Baixados em tempo de execução (não distribuídos pelo SMKON)
| Componente | Licença | Uso |
|---|---|---|
| Whisper (OpenAI), versões ONNX `onnx-community/whisper-base_timestamped` e `whisper-tiny_timestamped` | MIT | Baixados do Hugging Face pelo navegador da pessoa na primeira legenda automática. |

## Arquivos de teste
| Arquivo | Origem | Situação |
|---|---|---|
| `tests/e2e/assets/speech-jfk-vp9.mp4` | Áudio do discurso de posse de John F. Kennedy (20/01/1961), trecho de 11 s, sobre fundo liso | Obra do governo dos EUA: domínio público. |
