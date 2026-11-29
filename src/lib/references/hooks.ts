/**
 * Referências · padrões de gancho por regra (custo zero, sem modelo).
 *
 * Lê o título público e a anotação do gancho e marca os padrões que o roteiro
 * automático (R2) pode reaproveitar em texto próprio. Nada aqui copia o texto do
 * outro criador: só classifica a estrutura.
 */
import { HOOK_TAGS, type HookTag } from "./types.ts";

/** Minúsculas, sem acentos, espaços simples. */
export function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const RULES: Record<HookTag, RegExp[]> = {
  achado: [/\bachad(o|os|inho|inhos)\b/, /\b(descobri|encontrei)\b/, /\bachei (esse|essa|isso|um|uma)\b/],
  preco: [/r\$ ?\d/, /\b\d+ ?reais\b/, /\b(barat(o|a|inho|inha)|desconto|promo(cao|cional)?|cupom|oferta|centavos?|pechincha)\b/, /\b\d{1,2} ?% ?off\b/],
  pergunta: [/\?/, /^(voce sabia|sabia que|ja (viu|pensou)|por que|sera que|qual|quem|como assim)\b/],
  lista: [/\btop ?\d{1,2}\b/, /\b\d{1,2} (itens|coisas|achados|produtos|dicas|motivos|presentes|gadgets)\b/],
  review: [/\breview\b/, /\b(testei|analisei|usei por|minha opiniao|vale a pena|honesto|sincero)\b/],
  comparacao: [/\b(vs|versus)\b/, /\b(comparei|comparando|comparacao|melhor que|pior que|qual e melhor)\b/],
  tutorial: [/\b(como (usar|fazer|instalar|montar|limpar|configurar)|passo a passo|tutorial|aprenda)\b/],
  antes_depois: [/\bantes e depois\b/, /\b(transformacao|resultado de \d+ dias)\b/],
  urgencia: [/\b(so hoje|acaba hoje|ultimas unidades|ultimo dia|corre|corram|enquanto (durar|tiver)|antes que acabe|estoque limitado)\b/],
  prova_social: [/\b(mais vendid[oa]s?|viral(izou)?|todo mundo (ta|esta) (comprando|usando)|esgot(ou|ando)|\d+ ?mil vendid[oa]s)\b/],
};

/** Padrões presentes no texto, na ordem de HOOK_TAGS, sem repetição. */
export function detectHookTags(...texts: (string | null | undefined)[]): HookTag[] {
  const text = normalizeText(texts.filter(Boolean).join(" \n "));
  if (!text) return [];
  return HOOK_TAGS.filter((tag) => RULES[tag].some((rule) => rule.test(text)));
}
