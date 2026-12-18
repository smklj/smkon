import { mkdir } from "node:fs/promises";
import path from "node:path";
import { AUTH_FILE } from "../../playwright.config.mjs";
import { assertStagingTarget, expect, snap, test } from "./fixtures.mjs";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

const AUTH_UNAVAILABLE =
  "Supabase Auth de staging indisponível (projeto pausado ou fora do ar). Reative o projeto xoyasrizivadxnpmzzno no painel do Supabase.";

/** Espera a resposta do login (saiu de /login ou voltou com ?error=) e devolve o código de erro, se houver. */
async function loginOutcome(page) {
  await page.waitForURL((url) => url.pathname !== "/login" || url.searchParams.has("error"), { timeout: 15000 });
  return new URL(page.url()).searchParams.get("error");
}

test("staging isolado, login da conta QA e bootstrap do workspace", async ({ page, request }) => {
  if (!email || !password) throw new Error("E2E_EMAIL e E2E_PASSWORD são obrigatórios.");
  await assertStagingTarget(request);

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Acesse sua operação." })).toBeVisible();

  // Senha errada mostra erro genérico, sem revelar se o e-mail existe.
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill("senha-incorreta-e2e");
  await page.getByRole("button", { name: "Entrar" }).click();
  if ((await loginOutcome(page)) === "auth-unavailable") throw new Error(AUTH_UNAVAILABLE);
  await expect(page.getByText("E-mail ou senha inválidos.")).toBeVisible();

  // Página limpa: sem o ?error= da tentativa anterior, loginOutcome só casa com a resposta nova.
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();

  const loginError = await loginOutcome(page);
  if (loginError === "auth-unavailable") throw new Error(AUTH_UNAVAILABLE);
  if (loginError === "invalid-credentials") {
    throw new Error(
      "A conta QA foi recusada pelo staging: confira os secrets E2E_EMAIL/E2E_PASSWORD e o usuário em Authentication → Users.",
    );
  }
  if (loginError) throw new Error(`Login da conta QA falhou com ?error=${loginError}.`);

  await expect(page.getByRole("heading", { name: "Operação SMKON" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/painel");
  await snap(page, "00-overview");

  await mkdir(path.dirname(AUTH_FILE), { recursive: true });
  await page.context().storageState({ path: AUTH_FILE });
});
