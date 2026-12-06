/** Regras puras da galeria da PDP (navegação circular e origem do zoom). */

/** Imagem neutra para produto sem foto (nunca a foto de outro produto). */
export const PRODUCT_IMAGE_PLACEHOLDER = "/brand/sem-foto.svg";

export function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}

export type Rect = { left: number; top: number; width: number; height: number };

/** Origem do zoom em % (0–100) a partir da posição do ponteiro dentro da imagem. */
export function zoomOrigin(clientX: number, clientY: number, rect: Rect): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 50, y: 50 };
  const clamp = (v: number) => Math.min(100, Math.max(0, v));
  return {
    x: Math.round(clamp(((clientX - rect.left) / rect.width) * 100) * 10) / 10,
    y: Math.round(clamp(((clientY - rect.top) / rect.height) * 100) * 10) / 10,
  };
}

/** Lista de imagens válida: sem vazios nem repetidas, na ordem cadastrada. */
export function galleryImages(images: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of images) {
    const url = typeof raw === "string" ? raw.trim() : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}
