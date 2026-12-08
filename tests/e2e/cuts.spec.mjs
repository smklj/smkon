import { readFile } from "node:fs/promises";
import { expect, runId, snap, test } from "./fixtures.mjs";

// Fábrica de Reels R4: cortes automáticos como proposta da F5. O vídeo de teste tem a fala
// de John F. Kennedy (1961, domínio público) com 1,5 s de silêncio inserido depois de
// "my fellow Americans" (somado à pausa natural, ~2,7 s) e troca de cena (azul → laranja)
// em 8,0 s, no meio da fala. 12,5 s, VP9/Opus. Tudo é medido no navegador.
test("Fábrica R4: cortes automáticos tiram o silêncio, dividem na troca de cena e a legenda acompanha", async ({ page }) => {
  test.setTimeout(180_000);
  const fileName = `e2e-cortes-${runId}.mp4`;
  const title = `E2E Cortes ${runId}`;

  await page.goto("/midia");
  await page.getByLabel("Arquivo de mídia").setInputFiles({
    name: fileName,
    mimeType: "video/mp4",
    buffer: await readFile(new URL("./assets/cuts-jfk-vp9.mp4", import.meta.url)),
  });
  await page.getByRole("button", { name: "Enviar arquivo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Arquivo enviado" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ has: page.getByText(fileName, { exact: true }) });
  await row.getByText("Registrar licença").click();
  const license = row.getByRole("form", { name: `Licença de ${fileName}` });
  await license.getByLabel("Tipo de licença").selectOption("public_domain");
  await license.getByLabel("Quem concede").fill("Domínio público (governo dos EUA, 1961)");
  await license.getByLabel("Link da comprovação (https)").fill("https://huggingface.co/datasets/Xenova/transformers.js-docs/blob/main/jfk.wav");
  await license.getByRole("button", { name: "Salvar licença" }).click();
  await expect(row.getByText("Licenciada", { exact: true })).toBeVisible();

  await page.goto("/studio");
  await page.getByRole("button", { name: "Novo conteúdo" }).click();
  await page.getByLabel("Título interno *").fill(title);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rascunho salvo" })).toBeVisible();
  await page.getByRole("group", { name: "Tipo de peça visual" }).getByRole("button", { name: "Vídeo", exact: true }).click();
  const studio = page.locator(".video-studio");
  await studio.getByRole("button", { name: "+ Vídeo" }).click();
  await studio.getByRole("dialog", { name: "Vídeos da biblioteca" }).getByRole("button", { name: new RegExp(fileName) }).click();
  await expect(studio.getByRole("list", { name: "Vídeos escolhidos" }).getByRole("listitem")).toHaveCount(1);
  await studio.getByLabel("Roteiro para a legenda (opcional)").fill("And so my fellow Americans ask not what your country can do for you");
  await studio.getByRole("button", { name: "Montar vídeo" }).click();

  const editor = page.getByRole("region", { name: "Editor de vídeo" });
  await expect(editor.getByTestId("video-time")).toContainText("/ 00:12,5");
  const panel = editor.getByRole("region", { name: "Cortes automáticos" });
  await panel.getByRole("button", { name: "Propor cortes" }).click();
  const proposal = panel.getByTestId("auto-cuts-proposal");
  await expect(proposal).toBeVisible({ timeout: 120_000 });
  // O silêncio longo vira corte e a troca de cena divide o clipe. A legenda do roteiro (tempo estimado) ou é
  // recusada para retakes ou não acha frase repetida, dependendo de quantas palavras caem na pausa.
  const segments = proposal.getByRole("list", { name: "Trechos da proposta" });
  await expect(segments.getByRole("button", { name: /^Silêncio/ }).first()).toBeVisible();
  await expect(segments.getByRole("button", { name: /^Cena clipe dividido em 8,0 s/ })).toBeVisible();
  await expect(proposal).toContainText(/Retakes: (\d+% das palavras da legenda caem em silêncio|nenhuma frase recomeçada na legenda)/);
  await expect(proposal).toContainText(/Vídeo: .*clipes \(1 → \d+\), duração \(12,5 s → /);
  await snap(page, "73-fabrica-cortes-proposta");

  // Clicar num trecho leva o cursor até ele (ouvir antes de aplicar), sem mudar o vídeo.
  await segments.getByRole("button", { name: /^Silêncio/ }).first().click();
  await expect(editor.getByTestId("video-time")).not.toContainText("00:00,0 /");
  await expect(editor.getByTestId("video-time")).toContainText("/ 00:12,5");

  await proposal.getByRole("button", { name: "Aplicar cortes" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Cortes automáticos aplicados no rascunho \(\d+,\d s a menos\)/);
  await expect(editor.getByTestId("video-time")).not.toContainText("/ 00:12,5");

  // Desfazer volta o vídeo inteiro; refazer aplica de novo.
  await editor.getByRole("button", { name: "Desfazer" }).click();
  await expect(editor.getByTestId("video-time")).toContainText("/ 00:12,5");
  await editor.getByRole("button", { name: "Refazer" }).click();
  await expect(editor.getByTestId("video-time")).not.toContainText("/ 00:12,5");

  await editor.getByRole("button", { name: "Salvar na peça" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Vídeo salvo na peça \(versão 2\)/);

  const saved = await page.evaluate(async (pieceTitle) => {
    const list = await (await fetch("/api/content?limit=50")).json();
    const item = (list.items ?? []).find((entry) => entry.title === pieceTitle);
    const current = await (await fetch(`/api/content/scene?id=${item.id}`)).json();
    return current.scene.video;
  }, title);
  // Mais curto, sem buracos, com a cena laranja (a partir de 8,0 s do arquivo) num clipe próprio.
  expect(saved.duration).toBeLessThan(11);
  expect(saved.clips.length).toBeGreaterThanOrEqual(3);
  let cursor = 0;
  for (const clip of saved.clips) {
    expect(Math.abs(clip.start - cursor)).toBeLessThan(0.002);
    cursor = clip.start + clip.duration;
  }
  expect(saved.clips.some((clip) => Math.abs(clip.in - 8) < 0.01)).toBe(true);
  // O trecho de 2,3 a 4,6 s do arquivo (silêncio) não está em nenhum clipe.
  expect(saved.clips.some((clip) => clip.in < 3.5 && clip.in + clip.duration > 3.5)).toBe(false);
  // Legenda no tempo novo: em ordem, dentro do vídeo.
  const words = saved.captions.words;
  for (let i = 1; i < words.length; i += 1) expect(words[i].start).toBeGreaterThanOrEqual(words[i - 1].end - 0.0005);
  expect(words.at(-1).end).toBeLessThanOrEqual(saved.duration + 0.0005);

  await editor.getByRole("button", { name: "Fechar editor" }).click();
  await page.getByRole("button", { name: "Arquivar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Conteúdo arquivado." })).toBeVisible();
});
