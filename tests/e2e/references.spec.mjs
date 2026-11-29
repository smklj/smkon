import { expect, runId, snap, test } from "./fixtures.mjs";

// Fábrica de Reels R1. Roda contra o staging: enquanto a migration creator_references não for
// aplicada lá (pendência do owner), a tela mostra o aviso e o fluxo de gravação é pulado.
test("Referências: link de outro criador fica só como referência, com notas e arquivamento", async ({ page }) => {
  await page.goto("/studio/referencias");
  await expect(page.getByRole("heading", { level: 1, name: "Referências de criadores" })).toBeVisible();
  await expect(page.locator(".feedback-error")).toHaveCount(0);

  const pending = page.getByText("falta aplicar a migration da Fábrica de Reels (R1)");
  if (await pending.isVisible()) {
    await snap(page, "70-referencias-migration-pendente");
    test.skip(true, "Migration creator_references ainda não aplicada neste ambiente.");
  }

  const form = page.getByRole("form", { name: "Salvar referência por link" });

  // Link de plataforma fora da lista é recusado antes de qualquer gravação.
  await form.getByLabel("Link do vídeo ou anúncio").fill("https://kwai.com/video/123");
  await form.getByRole("button", { name: "Salvar referência" }).click();
  await expect(form.getByRole("alert")).toContainText("Plataforma não aceita");

  // Shopee não tem oEmbed: nenhuma chamada externa; título digitado e padrões de gancho por regra.
  const itemId = `${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
  const title = `E2E ${runId} achado de R$ 19,90`;
  await form.getByLabel("Link do vídeo ou anúncio").fill(`https://shopee.com.br/E2E-referencia-i.${itemId}?sp_atk=e2e`);
  await form.getByLabel("Título (se a plataforma não informar)").fill(title);
  await form.getByLabel("Gancho (com suas palavras)").fill("Preço na tela no primeiro segundo");
  await form.getByRole("button", { name: "Salvar referência" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Referência salva" })).toBeVisible();

  const row = page.locator("li.row").filter({ hasText: title });
  await expect(row).toContainText("Referência: não usar como mídia");
  await expect(row).toContainText("dados digitados");
  await expect(row).toContainText("Padrões de gancho: Achado, Preço");
  await expect(row.getByRole("link", { name: "Abrir na plataforma" })).toHaveAttribute("href", `https://shopee.com.br/E2E-referencia-i.${itemId}`);

  // O mesmo link (com rastreador diferente) não entra duas vezes.
  await form.getByLabel("Link do vídeo ou anúncio").fill(`https://shopee.com.br/E2E-referencia-i.${itemId}?utm_source=x`);
  await form.getByRole("button", { name: "Salvar referência" }).click();
  await expect(form.getByRole("alert")).toContainText("já está nas referências");
  await snap(page, "70-referencias");

  // Notas editáveis; arquivar tira da lista.
  await row.getByText("Editar notas").click();
  const notes = row.getByRole("form", { name: `Notas de ${title}` });
  await notes.getByLabel("Estrutura").fill("Gancho com preço → teste → link na bio");
  await notes.getByRole("button", { name: "Salvar notas" }).click();
  await expect(row).toContainText("Estrutura: Gancho com preço → teste → link na bio");

  await row.getByRole("button", { name: `Arquivar ${title}` }).click();
  await expect(page.locator("li.row").filter({ hasText: title })).toHaveCount(0);
});
