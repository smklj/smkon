import { expect, test } from "./fixtures.mjs";

test.describe("drawer mobile da loja", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("abre e fecha cinco vezes sem ocultar a navegação nem deixar overlay ativo", async ({ page }) => {
    await page.goto("/loja");
    const trigger = page.getByRole("button", { name: "Abrir menu de navegação" });
    const drawer = page.locator("#store-mobile-nav-drawer");
    const overlay = page.locator(".store-mobile-nav-overlay");
    const navegar = drawer.getByText("Navegar", { exact: true });

    for (let i = 0; i < 5; i += 1) {
      await trigger.click();
      await expect(drawer).toHaveClass(/is-open/);
      await expect(navegar).toBeVisible();
      await expect(drawer.getByRole("link", { name: "Produtos Físicos" })).toBeVisible();
      await expect(drawer.locator("[data-store-primary-nav-item]")).toHaveText([
        "Produtos Físicos",
        "Infoprodutos",
        "Achados da Shopee",
        "Catálogos",
        "Sites & APIs",
      ]);

      await drawer.getByRole("button", { name: "Fechar menu" }).click();
      // Durante o fechamento, a lista continua renderizada e visível até o painel sair.
      await expect(navegar).toBeVisible();
      await expect(drawer).not.toHaveClass(/is-open/);
      await expect(overlay).toHaveCSS("pointer-events", "none");
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.overlayOpen)).toBeUndefined();
    }
  });

  test("navega por NAVEGAR, CATEGORIAS e Sacola; Voltar recupera scroll e hambúrguer", async ({ page }) => {
    await page.goto("/loja");
    const trigger = page.getByRole("button", { name: "Abrir menu de navegação" });
    const drawer = page.locator("#store-mobile-nav-drawer");

    await trigger.click();
    await drawer.getByRole("link", { name: "Produtos Físicos" }).click();
    await expect(page).toHaveURL(/\/loja\/produtos\?tipo=fisico/);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");

    await page.goBack();
    await expect(page).toHaveURL(/\/loja\/?$/);
    await trigger.click();
    await expect(drawer).toHaveClass(/is-open/);

    const categoriesHeading = drawer.getByText("Categorias", { exact: true });
    if (await categoriesHeading.count()) {
      const firstCategory = drawer.locator(".store-mobile-nav-section-label")
        .filter({ hasText: "Categorias" })
        .locator("xpath=following-sibling::a[1]");
      await expect(firstCategory).toBeVisible();
      await firstCategory.click();
      await expect(page).toHaveURL(/\/loja\/produtos\?categoria=/);
      await page.goBack();
      await expect(page).toHaveURL(/\/loja\/?$/);
    } else {
      await drawer.getByRole("button", { name: "Fechar menu" }).click();
    }

    await trigger.click();
    await drawer.getByRole("link", { name: /Ir para Sacola/ }).click();
    await expect(page).toHaveURL(/\/loja\/carrinho/);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");

    await page.goBack();
    await expect(page).toHaveURL(/\/loja\/?$/);
    await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
    await trigger.click();
    await expect(drawer).toHaveClass(/is-open/);
    await drawer.getByRole("button", { name: "Fechar menu" }).click();
    await page.evaluate(() => window.scrollTo(0, 240));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });

  test("alinha o destaque entre filtros do catálogo e menu mobile", async ({ page }) => {
    await page.goto("/loja/produtos");
    const menuButton = page.getByRole("button", { name: "Abrir menu de navegação" });
    const drawer = page.locator("#store-mobile-nav-drawer");
    const kinds = page.getByRole("navigation", { name: "Tipo de produto" });

    await menuButton.click();
    await expect(drawer.locator('[data-store-primary-nav-item="todos"]')).toHaveAttribute("aria-current", "page");
    await drawer.getByRole("link", { name: "Produtos Físicos" }).click();
    await expect(page).toHaveURL(/tipo=fisico/);

    await menuButton.click();
    await expect(drawer.locator('[data-store-primary-nav-item="fisico"]')).toHaveAttribute("aria-current", "page");
    await drawer.getByRole("button", { name: "Fechar menu" }).click();

    await kinds.getByRole("link", { name: "Infoprodutos" }).click();
    await expect(page).toHaveURL(/tipo=digital/);
    await menuButton.click();
    await expect(drawer.locator('[data-store-primary-nav-item="digital"]')).toHaveAttribute("aria-current", "page");
  });
});

test.describe("menu vertical desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("segue a ordem principal dos catálogos", async ({ page }) => {
    await page.goto("/loja");
    await expect(page.locator(".store-sidebar [data-store-primary-nav-item]")).toHaveText([
      "Produtos Físicos",
      "Infoprodutos",
      "Achados da Shopee",
      "Catálogos",
      "Sites & APIs",
    ]);
  });
});
