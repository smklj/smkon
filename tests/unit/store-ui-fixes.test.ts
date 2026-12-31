import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("card do catálogo mantém o coração clicável acima do link que cobre o card", () => {
  const css = read("src/app/loja/store.css");
  const mediaBlock = css.match(/\.pcard-media\s*\{[^}]*\}/);
  assert.ok(mediaBlock, "bloco .pcard-media deve existir");
  assert.match(mediaBlock[0], /z-index:\s*2;/);
});

test("card do catálogo não aplica zoom nem deslocamento da imagem no hover do desktop", () => {
  const css = read("src/app/loja/store.css");
  assert.doesNotMatch(css, /\.pcard:hover\s+\.pcard-img\s*\{[^}]*transform:\s*scale/);
  assert.doesNotMatch(css, /\.pcard:hover\s+\.pcard-media\s*\{[^}]*transform:/);
});

test("vistos recentes não são persistidos em localStorage (somem ao recarregar)", () => {
  const src = read("src/lib/store/wishlist-context.tsx");
  assert.doesNotMatch(src, /writeStoredList\(\s*RECENT_KEY/);
  assert.doesNotMatch(src, /readStoredList\(\s*RECENT_KEY/);
  assert.match(src, /localStorage\.removeItem\(RECENT_KEY\)/);
});

test("faixa 'Continuar de onde você parou' não é mais renderizada na vitrine", () => {
  const shelf = read("src/components/store/SmartDiscoveryShelf.tsx");
  assert.doesNotMatch(shelf, /Continuar de onde você parou/);
  assert.doesNotMatch(shelf, /store-recent-strip/);
});
