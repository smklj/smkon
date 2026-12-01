import { readFile } from "node:fs/promises";
import { expect, runId, snap, test } from "./fixtures.mjs";

// Fábrica de Reels R5: montagem automática. Produto com preço e benefício verificados, dois
// vídeos licenciados com o nome do produto no arquivo e um sem licença (fica de fora). A
// montagem acha os vídeos, cobre o roteiro com tomadas alternadas cortadas no quadro e o
// vídeo salvo passa pela conferência do servidor (preço ligado, marca travada).
test("Fábrica R5: montagem automática acha os vídeos do produto e monta o roteiro inteiro", async ({ page }) => {
  test.setTimeout(240_000);
  const name = `E2E Montagem ${runId}`;
  const benefit = `Dobra e cabe na bolsa ${runId}`;
  const base = `e2e-montagem-${runId}`;
  const title = `E2E Montagem ${runId}`;

  await page.goto("/produtos");
  await page.getByLabel("Nome do produto").fill(name);
  await page.getByLabel("Fonte").selectOption("manual");
  await page.getByLabel("Tipo").selectOption("physical");
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page).toHaveURL(/\/produtos\/[0-9a-f-]{36}$/);
  const productUrl = page.url();
  const form = page.getByRole("region", { name: "Registrar evidência" });
  const evidenceRow = (claim) => page.getByRole("listitem").filter({ hasText: claim });
  async function verifiedEvidence(kind, claim, value) {
    await form.getByLabel("Tipo de evidência").selectOption(kind);
    await form.getByLabel("O que a fonte mostra").fill(claim);
    await form.getByLabel("Link da fonte (https)").fill("https://loja.example.com/e2e-montagem");
    if (value) await form.getByLabel(/^Valor/).fill(value);
    await form.getByRole("button", { name: "Registrar evidência" }).click();
    await expect(evidenceRow(claim).getByText("Pendente", { exact: true })).toBeVisible();
    await evidenceRow(claim).getByRole("button", { name: "Verificar" }).click();
    await expect(evidenceRow(claim).getByText("Verificada", { exact: true })).toBeVisible();
  }
  await verifiedEvidence("price", `Preço 59,90 ${runId}`, "59,90");
  await verifiedEvidence("other", benefit);

  // Dois vídeos próprios do produto (12,5 s e 2 s) e um terceiro sem licença.
  await page.goto("/midia");
  async function upload(fileName, asset, licensed) {
    await page.getByLabel("Arquivo de mídia").setInputFiles({
      name: fileName,
      mimeType: "video/mp4",
      buffer: await readFile(new URL(`./assets/${asset}`, import.meta.url)),
    });
    await page.getByRole("button", { name: "Enviar arquivo" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Arquivo enviado" })).toBeVisible();
    const row = page.getByRole("listitem").filter({ has: page.getByText(fileName, { exact: true }) });
    await expect(row).toBeVisible();
    if (!licensed) return;
    await row.getByText("Registrar licença").click();
    const license = row.getByRole("form", { name: `Licença de ${fileName}` });
    await license.getByLabel("Tipo de licença").selectOption("own_production");
    await license.getByLabel("Quem concede").fill("Equipe SMKON E2E");
    await license.getByRole("button", { name: "Salvar licença" }).click();
    await expect(row.getByText("Licenciada", { exact: true })).toBeVisible();
  }
  await upload(`${base}-sem-licenca.mp4`, "clip-vp9.mp4", false);
  await upload(`${base}-curto.mp4`, "clip-vp9.mp4", true);
  await upload(`${base}-longo.mp4`, "cuts-jfk-vp9.mp4", true);

  await page.goto("/studio");
  await page.getByRole("button", { name: "Novo conteúdo" }).click();
  await page.getByLabel("Título interno *").fill(title);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rascunho salvo" })).toBeVisible();
  await page.getByRole("group", { name: "Tipo de peça visual" }).getByRole("button", { name: "Vídeo", exact: true }).click();
  const studio = page.locator(".video-studio");

  const panel = studio.getByRole("region", { name: "Roteiro automático" });
  await panel.getByRole("searchbox", { name: "Buscar produto" }).fill(name);
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  const productSelect = panel.getByRole("combobox", { name: "Produto", exact: true });
  await expect(productSelect).toContainText(name);
  await productSelect.selectOption({ label: name });
  await panel.getByRole("button", { name: "Gerar roteiro" }).click();
  await expect(panel.getByTestId("factory-script")).toContainText("R$ 59,90");

  // Vídeos do produto: os dois licenciados entram, o sem licença fica de fora com o motivo.
  await studio.getByRole("button", { name: "Vídeos do produto" }).click();
  const chosen = studio.getByRole("list", { name: "Vídeos escolhidos" });
  await expect(chosen.getByRole("listitem")).toHaveCount(2, { timeout: 60_000 });
  await expect(chosen).toContainText(`${base}-longo.mp4`);
  await expect(chosen).toContainText(`${base}-curto.mp4`);
  await expect(chosen).toContainText(/12,5 s · licenciado · nome do arquivo tem "e2e", "montagem"/);
  const found = studio.getByRole("list", { name: "Vídeos do produto" });
  await expect(found).toContainText(`1 vídeo(s) do produto ficaram de fora pela licença: ${base}-sem-licenca.mp4 (sem licença registrada).`);

  const assembly = studio.getByRole("group", { name: "Montagem automática" });
  await assembly.getByRole("combobox", { name: "Som dos clipes" }).selectOption("mute");
  await snap(page, "74-fabrica-montagem-automatica");
  await assembly.getByRole("button", { name: "Montar automático" }).click();

  const editor = page.getByRole("region", { name: "Editor de vídeo" });
  await expect(editor.getByTestId("video-time")).toContainText(/\/ 00:1[0-3],\d/);
  await expect(editor.getByRole("button", { name: "Palavra Olha" }).first()).toBeVisible();
  await editor.getByRole("button", { name: "Salvar na peça" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Vídeo salvo na peça \(versão 2\)/);

  const saved = await page.evaluate(async (pieceTitle) => {
    const list = await (await fetch("/api/content?limit=50")).json();
    const item = (list.items ?? []).find((entry) => entry.title === pieceTitle);
    const current = await (await fetch(`/api/content/scene?id=${item.id}`)).json();
    return current.scene;
  }, title);
  const video = saved.video;
  expect(saved.template.id).toBe("smkon-reels");
  expect(video.duration).toBeGreaterThan(10);
  expect(video.duration).toBeLessThanOrEqual(13.3);
  expect(video.clips.length).toBeGreaterThanOrEqual(3);
  expect(video.clips.length).toBeLessThanOrEqual(40);
  // Os dois vídeos entram, alternados; nenhum clipe usa a primeira fração de segundo do arquivo.
  expect(new Set(video.clips.map((clip) => clip.assetId)).size).toBe(2);
  let cursor = 0;
  for (const clip of video.clips) {
    expect(Math.abs(clip.start - cursor)).toBeLessThan(0.002);
    expect(Math.abs(clip.start * 30 - Math.round(clip.start * 30))).toBeLessThan(0.05);
    expect(Math.abs(clip.in * 30 - Math.round(clip.in * 30))).toBeLessThan(0.05);
    expect(clip.in).toBeGreaterThanOrEqual(0.299);
    expect(clip.volume).toBe(0);
    cursor = clip.start + clip.duration;
  }
  expect(Math.abs(cursor - video.duration)).toBeLessThan(0.002);
  const layers = saved.pages[0].layers;
  expect(layers.find((layer) => layer.id === "logo").locked).toBe("brand");
  expect(layers.find((layer) => layer.id === "hook").time).toEqual({ start: 0, end: 3 });
  const price = layers.find((layer) => layer.id === "price");
  expect(price.text).toBe("R$ 59,90");
  expect(price.bind.field).toBe("price.value");
  expect(price.time.start).toBeGreaterThanOrEqual(3);
  expect(price.time.end).toBeLessThanOrEqual(video.duration - 3 + 0.001);
  expect(video.captions.words.at(-1).end).toBeLessThanOrEqual(video.duration + 0.0005);
  expect(video.captions.words.map((word) => word.text).join(" ")).not.toMatch(/R\$|59,90/);

  // R6: render sem pessoa da versão salva. Sem a migration no ambiente, o painel avisa e não pede.
  const render = editor.getByRole("region", { name: "Render no servidor" });
  await expect(render).toBeVisible();
  const renderApi = await page.evaluate(async (pieceTitle) => {
    const list = await (await fetch("/api/content?limit=50")).json();
    const item = (list.items ?? []).find((entry) => entry.title === pieceTitle);
    return (await fetch(`/api/factory/render?contentItemId=${item.id}`)).status;
  }, title);
  if (renderApi === 503) {
    test.info().annotations.push({ type: "R6", description: "migration content_renders ausente neste ambiente: painel só avisa" });
    await expect(render.getByText("O render no servidor ainda não está ativo neste ambiente.")).toBeVisible();
    await expect(render.getByRole("button", { name: "Renderizar no servidor" })).toBeDisabled();
  } else {
    expect(renderApi).toBe(200);
    await render.getByRole("button", { name: "Renderizar no servidor" }).click();
    const queued = render.locator("li[data-status='queued']").filter({ hasText: "Versão 2 (atual)" });
    await expect(queued).toBeVisible();
    await expect(render.getByRole("button", { name: "Render pedido" })).toBeDisabled();
    // Cancela para não deixar pedido do teste na fila do worker de staging.
    await queued.getByRole("button", { name: "Cancelar" }).click();
    await expect(render.locator("li[data-status='canceled']").first()).toBeVisible();
  }

  await editor.getByRole("button", { name: "Fechar editor" }).click();
  await page.getByRole("button", { name: "Arquivar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Conteúdo arquivado." })).toBeVisible();

  await page.goto(productUrl);
  await page.getByLabel("Status do produto").selectOption("archived");
  await page.getByRole("button", { name: "Alterar status" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status atualizado." })).toBeVisible();
});
