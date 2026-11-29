import { readFile } from "node:fs/promises";
import { expect, runId, snap, test } from "./fixtures.mjs";

// Fábrica de Reels R2: roteiro automático por regras a partir do produto e das evidências
// verificadas. Não depende da migration da R1 (sem a tabela de referências, o gancho é o
// padrão da marca). O preço entra no vídeo ligado à evidência e o servidor confere ao salvar.
test("Fábrica R2: roteiro automático do produto, preço ligado com fonte e data, vídeo salvo na peça", async ({ page }) => {
  test.setTimeout(240_000);
  const name = `E2E Roteiro ${runId}`;
  const benefit = `Dobra e cabe na bolsa ${runId}`;
  const fileName = `e2e-roteiro-${runId}.mp4`;
  const title = `E2E Fábrica ${runId}`;

  // Produto com preço verificado e um benefício verificado.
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
    await form.getByLabel("Link da fonte (https)").fill("https://loja.example.com/e2e-roteiro");
    if (value) await form.getByLabel(/^Valor/).fill(value);
    await form.getByRole("button", { name: "Registrar evidência" }).click();
    await expect(evidenceRow(claim).getByText("Pendente", { exact: true })).toBeVisible();
    await evidenceRow(claim).getByRole("button", { name: "Verificar" }).click();
    await expect(evidenceRow(claim).getByText("Verificada", { exact: true })).toBeVisible();
  }
  await verifiedEvidence("price", `Preço 59,90 ${runId}`, "59,90");
  await verifiedEvidence("other", benefit);

  // Clipe próprio, licenciado.
  await page.goto("/midia");
  await page.getByLabel("Arquivo de mídia").setInputFiles({
    name: fileName,
    mimeType: "video/mp4",
    buffer: await readFile(new URL("./assets/clip-vp9.mp4", import.meta.url)),
  });
  await page.getByRole("button", { name: "Enviar arquivo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Arquivo enviado" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ has: page.getByText(fileName, { exact: true }) });
  await row.getByText("Registrar licença").click();
  const license = row.getByRole("form", { name: `Licença de ${fileName}` });
  await license.getByLabel("Tipo de licença").selectOption("own_production");
  await license.getByLabel("Quem concede").fill("Equipe SMKON E2E");
  await license.getByRole("button", { name: "Salvar licença" }).click();
  await expect(row.getByText("Licenciada", { exact: true })).toBeVisible();

  // Peça nova, aba Vídeo, 5 clipes de 2 s (10 s: cabe o preço).
  await page.goto("/studio");
  await page.getByRole("button", { name: "Novo conteúdo" }).click();
  await page.getByLabel("Título interno *").fill(title);
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Rascunho salvo" })).toBeVisible();
  await page.getByRole("group", { name: "Tipo de peça visual" }).getByRole("button", { name: "Vídeo", exact: true }).click();
  const studio = page.locator(".video-studio");
  for (let i = 0; i < 5; i += 1) {
    await studio.getByRole("button", { name: "+ Vídeo" }).click();
    await studio.getByRole("dialog", { name: "Vídeos da biblioteca" }).getByRole("button", { name: new RegExp(fileName) }).click();
  }
  await expect(studio.getByRole("list", { name: "Vídeos escolhidos" }).getByRole("listitem")).toHaveCount(5);

  // Roteiro automático.
  const panel = studio.getByRole("region", { name: "Roteiro automático" });
  await panel.getByRole("searchbox", { name: "Buscar produto" }).fill(name);
  await panel.getByRole("button", { name: "Buscar", exact: true }).click();
  // <option> de um <select> fechado não é "renderizado": confere pelo texto do próprio select.
  const productSelect = panel.getByRole("combobox", { name: "Produto", exact: true });
  await expect(productSelect).toContainText(name);
  await productSelect.selectOption({ label: name });
  await panel.getByRole("button", { name: "Gerar roteiro" }).click();
  const result = panel.getByTestId("factory-script");
  await expect(result).toContainText(/R\$ 59,90 · Preço em loja\.example\.com em \d{2}\/\d{2}\/\d{4} · vale para publicar até \d{2}\/\d{2}\/\d{4}/);
  await expect(result.getByRole("list", { name: "Trechos do roteiro" })).toContainText("Olha o preço.");
  await expect(result.getByLabel("Legenda sugerida do post")).toHaveValue(/R\$ 59,90 · Preço em loja\.example\.com em \d{2}\/\d{2}\/\d{4}\./);
  await expect(studio.getByLabel("Chamada final (últimos 3 s)")).toHaveValue("LINK NA BIO");
  const hook = await studio.getByLabel("Gancho (primeiros 3 s)").inputValue();
  expect(hook.length).toBeGreaterThan(0);
  expect(hook.length).toBeLessThanOrEqual(60);
  const narration = await studio.getByLabel("Roteiro para a legenda (opcional)").inputValue();
  expect(narration).toContain("Olha o preço.");
  expect(narration).not.toMatch(/R\$|59,90/);
  await snap(page, "71-fabrica-roteiro-automatico");

  // Monta: preço ligado na tela; salvar passa pela conferência do servidor.
  await studio.getByRole("button", { name: "Montar vídeo" }).click();
  const editor = page.getByRole("region", { name: "Editor de vídeo" });
  await expect(editor.getByTestId("video-time")).toContainText("/ 00:10,0");
  await expect(editor.getByRole("button", { name: "Palavra Olha" }).first()).toBeVisible();
  await editor.getByRole("button", { name: "Salvar na peça" }).click();
  await expect(editor.locator(".scene-save-ok")).toContainText(/Vídeo salvo na peça \(versão 2\)/);

  // O documento salvo tem o preço ligado à evidência; forjar o texto pela API é recusado.
  const saved = await page.evaluate(async (pieceTitle) => {
    const list = await (await fetch("/api/content?limit=50")).json();
    const item = (list.items ?? []).find((entry) => entry.title === pieceTitle);
    const current = await (await fetch(`/api/content/scene?id=${item.id}`)).json();
    const scene = current.scene;
    const price = scene.pages[0].layers.find((layer) => layer.id === "price");
    const source = scene.pages[0].layers.find((layer) => layer.id === "price-source");
    const before = { text: price.text, field: price.bind?.field, source: source.text, sourceField: source.bind?.field, time: price.time, duration: scene.video.duration };
    price.text = "R$ 9,90";
    const res = await fetch("/api/content/scene", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, scene, expectedHash: current.content_hash }),
    });
    return { before, status: res.status, body: await res.json() };
  }, title);
  expect(saved.before.text).toBe("R$ 59,90");
  expect(saved.before.field).toBe("price.value");
  expect(saved.before.sourceField).toBe("price.source");
  expect(saved.before.source).toMatch(/^Preço em loja\.example\.com em \d{2}\/\d{2}\/\d{4}$/);
  expect(saved.before.time.start).toBeGreaterThanOrEqual(3);
  expect(saved.before.time.end).toBeLessThanOrEqual(saved.before.duration - 3);
  expect(saved.status).toBe(400);
  expect(saved.body.error).toContain('deve mostrar "R$ 59,90"');

  await editor.getByRole("button", { name: "Fechar editor" }).click();
  await page.getByRole("button", { name: "Arquivar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Conteúdo arquivado." })).toBeVisible();

  await page.goto(productUrl);
  await page.getByLabel("Status do produto").selectOption("archived");
  await page.getByRole("button", { name: "Alterar status" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status atualizado." })).toBeVisible();
});
