import { addBypass, appOrigin, bypassHeaders, expect, snap, test } from "./fixtures.mjs";

const MODULES = [
  { path: "/painel", heading: "Operação SMKON", name: "01-overview" },
  { path: "/produtos", heading: "Inteligência de produtos", name: "02-produtos" },
  { path: "/studio", heading: "Content Studio", name: "03-studio" },
  { path: "/agentes", heading: "Agentes de IA", name: "04-agentes" },
  { path: "/financeiro", heading: "Financeiro", name: "05-financeiro" },
  { path: "/calendario", heading: "Calendário editorial", name: "04-calendario" },
  { path: "/midia", heading: "Mídia e licenças", name: "06-midia" },
  { path: "/audiencia", heading: "Audiência e CRM", name: "07-audiencia" },
  { path: "/admin", heading: "Administração", name: "08-admin" },
  { path: "/aprovacoes", heading: "O que espera você", name: "10-aprovacoes" },
];

for (const target of MODULES) {
  test(`módulo ${target.path} carrega sem erro`, async ({ page }) => {
    await page.goto(target.path);
    await expect(page.getByRole("heading", { level: 1, name: target.heading })).toBeVisible();
    // Só mensagens de erro do SMKON (o anunciador de rotas do Next também usa role="alert").
    await expect(page.locator(".feedback-error")).toHaveCount(0);
    await snap(page, target.name);
  });
}

test("visitante sem sessão é levado ao login preservando o destino", async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL: appOrigin });
  await addBypass(context);
  const page = await context.newPage();
  await page.goto("/produtos");
  await expect(page).toHaveURL(/\/login\?next=%2Fprodutos$/);
  await expect(page.getByRole("heading", { name: "Acesse sua operação." })).toBeVisible();
  await context.close();
});

test("API sem sessão responde 401 em JSON", async ({ playwright }) => {
  // Sessão vazia explícita: o runner aplicaria o storageState do projeto (usuário logado).
  const api = await playwright.request.newContext({
    baseURL: appOrigin,
    extraHTTPHeaders: bypassHeaders,
    storageState: { cookies: [], origins: [] },
  });
  const response = await api.get("/api/products");
  expect(response.status()).toBe(401);
  expect((await response.json()).error).toBeTruthy();
  await api.dispose();
});

test("headers de segurança presentes", async ({ request }) => {
  const response = await request.get("/login", { headers: bypassHeaders });
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["strict-transport-security"]).toContain("max-age=");
});

test("caixa de aprovação: resumo e seções, com acesso pelo painel", async ({ page }) => {
  await page.goto("/painel");
  await page.getByRole("link", { name: "Caixa de aprovação" }).click();
  await expect(page).toHaveURL(/\/aprovacoes$/);
  await expect(page.getByRole("heading", { level: 1, name: "O que espera você" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Resumo das últimas 24 horas" })).toContainText("Esperando decisão");
  for (const title of ["Conteúdos para aprovar", "Evidências para verificar", "Ações externas", "Publicações que falharam no teste", "Agentes com falha (24 h)", "Missões puladas (24 h)"]) {
    await expect(page.getByRole("region", { name: title })).toBeVisible();
  }
  // A caixa só leva às decisões: nenhum botão aprova ou publica daqui.
  await expect(page.getByRole("button", { name: /aprovar|publicar/i })).toHaveCount(0);
});
