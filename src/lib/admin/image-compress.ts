/**
 * Compressão de imagem no navegador antes do upload de produto no painel.
 * Redimensiona o maior lado para até 1200px e converte para WebP (qualidade 0.82),
 * mantendo o peso dentro do orçamento de performance (<= 150 KB na maioria das fotos).
 */

export async function compressProductImage(
  file: File,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<File> {
  const maxDim = options.maxDimension ?? 1200;
  const quality = options.quality ?? 0.82;

  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Não foi possível decodificar a imagem selecionada."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const toBlob = (type: string, q: number) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob((blob) => resolve(blob), type, q));

    let blob = await toBlob("image/webp", quality);
    let outType = "image/webp";
    let outExt = "webp";

    if (!blob || blob.type !== "image/webp") {
      // Preenche fundo branco antes do fallback JPEG para PNGs transparentes não ficarem pretos.
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
      blob = await toBlob("image/jpeg", quality);
      outType = "image/jpeg";
      outExt = "jpg";
    }

    if (!blob) return file;

    // Se a imagem original já era WebP menor e dentro da dimensão máxima, preserva o original.
    if (file.type === "image/webp" && scale === 1 && file.size <= blob.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "produto";
    return new File([blob], `${baseName}.${outExt}`, { type: outType });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
