import { readFile } from "node:fs/promises";
import { expect, runId, snap, test } from "./fixtures.mjs";

// Fábrica de Reels R3: legenda automática grátis. O Whisper (transformers.js, WASM) roda no
// navegador sobre o áudio do vídeo montado; o runtime ONNX vem do próprio app (/vendor/ort) e
// o modelo, do Hugging Face (baixado uma vez). Áudio de teste: discurso de posse de John F.
// Kennedy (1961), domínio público (obra do governo dos EUA), 11 s, VP9/Opus.
test("Fábrica R3: legenda automática transcreve a fala do vídeo palavra a palavra e salva na peça", async ({ page }) => {
  test.setTimeout(300_000);
  const fileName = `e2e-fala-${runId}.mp4`;
  const title = `E2E Legenda ${runId}`;

  await page.goto("/midia");
  await page.getByLabel("Arquivo de mídia").setInputFiles({
    name: fileName,
    mimeType: "video/mp4",
    buffer: await readFile(new URL("./assets/speech-jfk-vp9.mp4", import.meta.url)),
  });
  await page.getByRole("button", { name: "Enviar arquivo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Arquivo enviado" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ has: page.getByText(fileName, { exact: true }) });
  await row.getByText("Registrar licença").click();
  const license = row.getByRole("form", { name: `Licença de ${fileName}` });
  await license.getByLabel("Tipo de licença").selectOption("public_domain");
  await license.getByLabel("Quem concede").fill("Domínio público (governo dos EUA, 1961)");
  // Domínio público exige comprovação: o arquivo de origem do áudio, publicado no Hugging Face.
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
  // Roteiro com a grafia que a legenda deve seguir onde bater com a fala.
  await studio.getByLabel("Roteiro para a legenda (opcional)").fill("And so, my fellow Americans: ask not what your country can do for you.");
  await studio.getByRole("button", { name: "Montar vídeo" }).click();

  const editor = page.getByRole("region", { name: "Editor de vídeo" });
  await expect(editor.getByTestId("video-time")).toContainText("/ 00:11,0");
  const auto = editor.getByRole("group", { name: "Legenda automática" });
  await auto.getByRole("combobox", { name: "Idioma da fala" }).selectOption("english");
  await auto.getByRole("combobox", { name: "Modelo" }).selectOption("tiny");
  await auto.getByRole("button", { name: "Legenda automática" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Legenda automática: \d+ palavras transcritas no seu navegador/, { timeout: 240_000 });
  // Palavras da fala (inclusive as que não estão no roteiro) e grafia do roteiro onde bateu.
  await expect(editor.getByRole("button", { name: "Palavra Americans:" })).toBeVisible();
  await expect(editor.getByRole("button", { name: /^Palavra country/ }).first()).toBeVisible();
  await snap(page, "72-fabrica-legenda-automatica");

  await editor.getByRole("button", { name: "Salvar na peça" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Vídeo salvo na peça \(versão 2\)/);

  // A legenda salva tem as palavras no tempo da fala (o discurso começa depois de 0,5 s).
  const saved = await page.evaluate(async (pieceTitle) => {
    const list = await (await fetch("/api/content?limit=50")).json();
    const item = (list.items ?? []).find((entry) => entry.title === pieceTitle);
    const current = await (await fetch(`/api/content/scene?id=${item.id}`)).json();
    return current.scene.video.captions.words;
  }, title);
  const texts = saved.map((word) => word.text.toLowerCase().replace(/[^a-z]/g, ""));
  for (const expected of ["fellow", "americans", "country"]) expect(texts).toContain(expected);
  expect(saved[0].start).toBeGreaterThan(0.3);
  for (let i = 1; i < saved.length; i += 1) expect(saved[i].start).toBeGreaterThanOrEqual(saved[i - 1].end - 0.0005);
  expect(saved.at(-1).end).toBeLessThanOrEqual(11);

  await editor.getByRole("button", { name: "Fechar editor" }).click();
  await page.getByRole("button", { name: "Arquivar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Conteúdo arquivado." })).toBeVisible();
});
