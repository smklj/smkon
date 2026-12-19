/**
 * Conversão exata entre texto monetário BRL ("129,90" / "1.299,90") e inteiros em centavos.
 * Zero aritmética de ponto flutuante sobre preço.
 */
export function parseBRLToCents(raw: string): number | null {
  const clean = raw.replace(/[R$\s]/g, "").trim();
  if (!clean) return null;
  // Suporta formato pt-BR ("1.299,90" ou "129,90") e formato decimal ("129.90")
  const normalized = clean.includes(",")
    ? clean.replace(/\./g, "").replace(",", ".")
    : clean;
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [wholeStr, fracStr = ""] = normalized.split(".");
  const whole = Number.parseInt(wholeStr, 10);
  const frac = Number.parseInt(fracStr.padEnd(2, "0"), 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) return null;
  return whole * 100 + frac;
}

export function centsToBRLInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents) || cents <= 0) return "";
  const whole = Math.floor(cents / 100);
  const frac = Math.abs(cents % 100);
  return `${whole.toLocaleString("pt-BR")},${String(frac).padStart(2, "0")}`;
}
