/**
 * Exportação em blocos (tiles) — M1.
 *
 * Uma saída grande (até 8K) é dividida em blocos que cabem no limite de textura da GPU
 * e num teto de memória por passada. Cada bloco é composto com as mesmas matrizes da
 * prévia (só a região do documento muda) e as camadas vetoriais são rasterizadas de
 * novo, nítidas, na escala da exportação. Funções puras.
 */
import type { Rect } from "./affine.ts";

/** Lado maior da exportação: 8K (8192 px). */
export const MAX_EXPORT_EDGE = 8192;

/** Lado de bloco padrão: equilíbrio entre número de passadas e memória (4096² RGBA16F ≈ 128 MiB). */
export const DEFAULT_TILE_EDGE = 2048;

export type ExportSizeRequest = { mode: "scale"; scale: number } | { mode: "long-edge"; pixels: number };

/** scaleX/scaleY = pixels por unidade do documento (podem diferir na 4ª casa pelo arredondamento). */
export type ExportSize = { width: number; height: number; scaleX: number; scaleY: number };

export function resolveExportSize(docWidth: number, docHeight: number, request: ExportSizeRequest): ExportSize {
  if (!(docWidth > 0 && docHeight > 0)) throw new RangeError("Documento sem tamanho.");
  const longest = Math.max(docWidth, docHeight);
  let scale = request.mode === "scale" ? request.scale : request.pixels / longest;
  if (!(scale > 0) || !Number.isFinite(scale)) throw new RangeError("Escala de exportação inválida.");
  // Nunca passa de 8K no lado maior.
  scale = Math.min(scale, MAX_EXPORT_EDGE / longest);
  const width = Math.max(1, Math.round(docWidth * scale));
  const height = Math.max(1, Math.round(docHeight * scale));
  return { width, height, scaleX: width / docWidth, scaleY: height / docHeight };
}

export type Tile = {
  /** Posição e tamanho em pixels da saída. */
  px: Rect;
  /** Mesma região em unidades do documento. */
  doc: Rect;
  index: number;
};

/**
 * Grade de blocos sem sobreposição que cobre exatamente a saída.
 * `maxEdge` deve vir de min(MAX_TEXTURE_SIZE, MAX_RENDERBUFFER_SIZE, teto de memória).
 */
export function planTiles(size: ExportSize, maxEdge: number = DEFAULT_TILE_EDGE): Tile[] {
  const edge = Math.max(64, Math.floor(maxEdge));
  const cols = Math.ceil(size.width / edge);
  const rows = Math.ceil(size.height / edge);
  const tiles: Tile[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * edge;
      const y = row * edge;
      const width = Math.min(edge, size.width - x);
      const height = Math.min(edge, size.height - y);
      tiles.push({
        index: tiles.length,
        px: { x, y, width, height },
        doc: { x: x / size.scaleX, y: y / size.scaleY, width: width / size.scaleX, height: height / size.scaleY },
      });
    }
  }
  return tiles;
}

/** Bytes por pixel de cada formato de buffer usado pelo compositor. */
export const BYTES_PER_PIXEL = { rgba8: 4, rgba16f: 8 } as const;

/**
 * Memória de GPU de uma passada (acumulador + cópia de fundo + 1 buffer por nível de
 * grupo isolado + leitura RGBA8) e memória de CPU da imagem final.
 */
export function estimateExportMemory(size: ExportSize, tileEdge: number, groupDepth: number, float: boolean): { gpuBytes: number; cpuBytes: number } {
  const tile = Math.min(tileEdge, size.width) * Math.min(tileEdge, size.height);
  const bpp = float ? BYTES_PER_PIXEL.rgba16f : BYTES_PER_PIXEL.rgba8;
  const gpuBytes = tile * bpp * (2 + groupDepth) + tile * BYTES_PER_PIXEL.rgba8;
  const cpuBytes = size.width * size.height * BYTES_PER_PIXEL.rgba8;
  return { gpuBytes, cpuBytes };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${units[unit]}`;
}
