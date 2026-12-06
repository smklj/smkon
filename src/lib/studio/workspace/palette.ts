/**
 * Busca da paleta de comandos (Ctrl+K): correspondência aproximada por subsequência, sem
 * acento e sem caixa, com bônus para início de palavra e letras seguidas (como no VS Code e
 * no Figma). Pura.
 */

export function foldText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Pontuação (maior = melhor) e posições casadas; null se a consulta não casa. */
export function fuzzyMatch(query: string, text: string): { score: number; positions: number[] } | null {
  const q = foldText(query).replace(/\s+/g, "");
  if (!q) return { score: 0, positions: [] };
  const t = foldText(text);
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const char of q) {
    const index = t.indexOf(char, from);
    if (index < 0) return null;
    const wordStart = index === 0 || /[\s\-—/(]/.test(t[index - 1]);
    score += 1 + (wordStart ? 6 : 0) + (index === previous + 1 ? 4 : 0);
    score -= Math.min(3, (index - from) * 0.1);
    positions.push(index);
    previous = index;
    from = index + 1;
  }
  // Consulta que é prefixo do texto ganha muito; texto curto ganha um pouco.
  if (t.startsWith(q)) score += 12;
  score -= t.length * 0.02;
  return { score, positions };
}

export function rankItems<T>(query: string, items: readonly T[], text: (item: T) => string, limit = 50): Array<{ item: T; score: number; positions: number[] }> {
  const out: Array<{ item: T; score: number; positions: number[] }> = [];
  for (const item of items) {
    const match = fuzzyMatch(query, text(item));
    if (match) out.push({ item, ...match });
  }
  if (query.trim()) out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}
