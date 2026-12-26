import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateEngineeringQuote,
  DEFAULT_QUOTE_ADMIN_CONFIG,
  INTEGRATIONS_CATALOG,
  MODULES_CATALOG,
  SOLUTION_CATEGORIES,
  SOLUTIONS_CATALOG,
  type EngineeringQuoteInput,
} from "../../src/lib/store/quote-engine.ts";

const BASE_INPUT: EngineeringQuoteInput = {
  solutionId: "ecommerce_store",
  pagesOrScreens: 8,
  expectedUsers: "up_to_5k",
  needsAdminPanel: true,
  permissionLevels: "rbac",
  needsAutomations: false,
  needsAi: false,
  responsiveness: "mobile_first",
  moduleIds: [],
  integrationIds: ["int_mercadopago"],
  frontend: "nextjs",
  backend: "nodejs",
  database: "postgresql",
  infraIds: ["cloud", "cdn"],
  securityLevel: "enhanced",
  urgency: "standard",
  includeDeploy: true,
  includeMaintenance: false,
  includeSupport: false,
  includeQa: true,
};

test("Simulador V2 expõe 5 categorias, 89 soluções, 57 módulos e 36 integrações", () => {
  assert.equal(SOLUTION_CATEGORIES.length, 5);
  assert.equal(SOLUTIONS_CATALOG.length, 89);
  assert.equal(MODULES_CATALOG.length, 57);
  assert.equal(INTEGRATIONS_CATALOG.length, 36);
});

test("Impede cobrança duplicada de módulos já incluídos na solução base", () => {
  const ecomSol = SOLUTIONS_CATALOG.find((s) => s.id === "ecommerce_store")!;
  const includedId = ecomSol.includedModules[0];
  const extraId = MODULES_CATALOG.find((m) => !ecomSol.includedModules.includes(m.id))!.id;
  const res = calculateEngineeringQuote({
    ...BASE_INPUT,
    solutionId: "ecommerce_store",
    moduleIds: [includedId, extraId],
  });

  assert.equal(res.deduplicatedModules.some((m) => m.id === includedId), true);
  assert.equal(res.billedModules.some((m) => m.id === includedId), false);
  assert.equal(res.billedModules.some((m) => m.id === extraId), true);
});

test("Gera recomendações inteligentes contextuais para e-commerce e SaaS", () => {
  const ecom = calculateEngineeringQuote({
    ...BASE_INPUT,
    solutionId: "ecommerce_store",
    integrationIds: [],
  });
  assert.ok(ecom.recommendations.length > 0);

  const saas = calculateEngineeringQuote({
    ...BASE_INPUT,
    solutionId: "saas_system",
    moduleIds: [],
    integrationIds: [],
  });
  assert.ok(saas.recommendations.length > 0);
});

test("Detecta incompatibilidades técnicas reais (Kubernetes + Hospedagem Compartilhada)", () => {
  const res = calculateEngineeringQuote({
    ...BASE_INPUT,
    infraIds: ["shared_hosting", "kubernetes"],
  });
  assert.equal(res.alerts.some((a) => a.severity === "warning"), true);
});

test("Aplica overrides de preço e margem comercial interna configurados no Admin", () => {
  const standard = calculateEngineeringQuote(BASE_INPUT, DEFAULT_QUOTE_ADMIN_CONFIG);
  const withMargin = calculateEngineeringQuote(BASE_INPUT, {
    ...DEFAULT_QUOTE_ADMIN_CONFIG,
    commercialMarginPercent: 20,
  });
  assert.ok(withMargin.totalInvestmentCents > standard.totalInvestmentCents);
});

test("Separa custo de desenvolvimento da integração e custos recorrentes de terceiros", () => {
  const res = calculateEngineeringQuote({
    ...BASE_INPUT,
    integrationIds: ["int_stripe", "int_openai"],
  });
  assert.equal(res.integrations.length, 2);
  assert.ok(res.integrations.every((i) => i.devCostCents > 0));
  assert.ok(res.externalRecurringNotes.length >= 2);
});
