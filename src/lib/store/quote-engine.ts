import {
  INTEGRATIONS_CATALOG,
  INTEGRATION_GROUPS,
  MODULES_CATALOG,
  MODULE_GROUPS,
  SOLUTIONS_CATALOG,
  SOLUTION_CATEGORIES,
  TECH_OPTIONS,
  type ComplexityLevel,
  type ExternalIntegrationItem,
  type FunctionalModuleItem,
  type SolutionItem,
} from "./quote-catalog.ts";

export {
  INTEGRATIONS_CATALOG,
  INTEGRATION_GROUPS,
  MODULES_CATALOG,
  MODULE_GROUPS,
  SOLUTIONS_CATALOG,
  SOLUTION_CATEGORIES,
  TECH_OPTIONS,
};

export type SoftwareUrgency = "standard" | "priority" | "express";
export type SecurityLevel = "standard" | "enhanced" | "enterprise";
export type UserScale = "up_to_500" | "up_to_5k" | "up_to_50k" | "enterprise";
export type PermissionDepth = "none" | "basic" | "rbac" | "multi_tenant";

export type QuoteAdminConfig = {
  solutionPriceOverrides: Record<string, number>;
  solutionActiveOverrides: Record<string, boolean>;
  modulePriceOverrides: Record<string, number>;
  moduleActiveOverrides: Record<string, boolean>;
  integrationPriceOverrides: Record<string, number>;
  integrationActiveOverrides: Record<string, boolean>;
  complexityMultipliers: Record<ComplexityLevel, number>;
  urgencyMultipliers: Record<SoftwareUrgency, number>;
  pageExtraCents: number;
  deployServiceCents: number;
  qaPercent: number;
  maintenanceMonthlyCents: number;
  supportMonthlyCents: number;
  commercialMarginPercent: number;
  maxAuthorizedDiscountPercent: number;
  proposalValidityDays: number;
  commercialTerms: string;
  warrantyAndSupportTerms: string;
};

export const DEFAULT_QUOTE_ADMIN_CONFIG: QuoteAdminConfig = {
  solutionPriceOverrides: {},
  solutionActiveOverrides: {},
  modulePriceOverrides: {},
  moduleActiveOverrides: {},
  integrationPriceOverrides: {},
  integrationActiveOverrides: {},
  complexityMultipliers: {
    baixa: 1.0,
    media: 1.0,
    alta: 1.05,
    enterprise: 1.12,
  },
  urgencyMultipliers: {
    standard: 1.0,
    priority: 1.15,
    express: 1.35,
  },
  pageExtraCents: 15000, // R$ 150 por tela/página/endpoint acima de 5
  deployServiceCents: 45000, // R$ 450 implantação + domínio + SSL
  qaPercent: 10, // 10% sobre core para testes e homologação
  maintenanceMonthlyCents: 49000, // R$ 490/mês opcional
  supportMonthlyCents: 35000, // R$ 350/mês opcional
  commercialMarginPercent: 0, // configurável pelo admin, nunca exposto ao cliente
  maxAuthorizedDiscountPercent: 15,
  proposalValidityDays: 15,
  commercialTerms:
    "40% na aprovação do escopo, 30% na entrega de homologação e 30% na publicação em produção. Pagamento via PIX, boleto ou cartão.",
  warrantyAndSupportTerms:
    "Garantia corretiva de 90 dias após entrega em produção para o escopo contratado. Evoluções e suporte contínuo disponíveis via plano mensal opcional.",
};

export type EngineeringQuoteInput = {
  solutionId: string;
  pagesOrScreens: number;
  expectedUsers: UserScale;
  needsAdminPanel: boolean;
  permissionLevels: PermissionDepth;
  needsAutomations: boolean;
  needsAi: boolean;
  responsiveness: "responsive" | "mobile_first" | "desktop_only";
  moduleIds: string[];
  integrationIds: string[];
  frontend: string;
  backend: string;
  database: string;
  infraIds: string[];
  securityLevel: SecurityLevel;
  urgency: SoftwareUrgency;
  includeDeploy: boolean;
  includeMaintenance: boolean;
  includeSupport: boolean;
  includeQa: boolean;
  discountPercent?: number;
};

export type QuoteBreakdownItem = {
  id: string;
  label: string;
  amountCents: number;
  recurring?: boolean;
  note?: string;
};

export type SmartRecommendation = {
  id: string;
  targetType: "module" | "integration" | "tech";
  targetId: string;
  title: string;
  reason: string;
};

export type QuoteAlert = {
  severity: "info" | "warning";
  title: string;
  message: string;
};

export type ProposalStage = {
  step: number;
  name: string;
  days: number;
  investmentCents: number;
  deliverable: string;
};

export type EngineeringQuoteResult = {
  solutionId: string;
  solutionName: string;
  categoryName: string;
  complexity: ComplexityLevel;
  breakdown: QuoteBreakdownItem[];
  includedModules: Array<{ id: string; name: string }>;
  billedModules: Array<{ id: string; name: string; priceCents: number }>;
  deduplicatedModules: Array<{ id: string; name: string; reason: string }>;
  integrations: Array<{
    id: string;
    name: string;
    devCostCents: number;
    externalRecurringHint: string;
    implementationType: string;
  }>;
  subtotalCents: number;
  discountCents: number;
  totalInvestmentCents: number;
  minEstimateCents: number;
  maxEstimateCents: number;
  monthlyRecurringCents: number;
  externalRecurringNotes: string[];
  estimatedDays: number;
  stages: ProposalStage[];
  deliverables: string[];
  recommendedStack: string[];
  recommendations: SmartRecommendation[];
  alerts: QuoteAlert[];
  validityDays: number;
  commercialTerms: string;
  warrantyAndSupportTerms: string;
};

export function resolveCatalogWithConfig(config: QuoteAdminConfig = DEFAULT_QUOTE_ADMIN_CONFIG) {
  const solutions: SolutionItem[] = SOLUTIONS_CATALOG.map((s) => ({
    ...s,
    baseCents: config.solutionPriceOverrides[s.id] ?? s.baseCents,
    active: config.solutionActiveOverrides[s.id] ?? s.active ?? true,
  }));

  const modules: FunctionalModuleItem[] = MODULES_CATALOG.map((m) => ({
    ...m,
    priceCents: config.modulePriceOverrides[m.id] ?? m.priceCents,
    active: config.moduleActiveOverrides[m.id] ?? m.active ?? true,
  }));

  const integrations: ExternalIntegrationItem[] = INTEGRATIONS_CATALOG.map((i) => ({
    ...i,
    devCostCents: config.integrationPriceOverrides[i.id] ?? i.devCostCents,
    active: config.integrationActiveOverrides[i.id] ?? i.active ?? true,
  }));

  return {
    categories: SOLUTION_CATEGORIES,
    moduleGroups: MODULE_GROUPS,
    integrationGroups: INTEGRATION_GROUPS,
    solutions,
    modules,
    integrations,
    techOptions: TECH_OPTIONS,
  };
}

export function buildSmartRecommendations(
  input: EngineeringQuoteInput,
  solution: SolutionItem,
  activeModulesMap: Map<string, FunctionalModuleItem>,
  activeIntegrationsMap: Map<string, ExternalIntegrationItem>,
): { recommendations: SmartRecommendation[]; alerts: QuoteAlert[] } {
  const selectedMods = new Set([...solution.includedModules, ...input.moduleIds]);
  const selectedInts = new Set(input.integrationIds);
  const recommendations: SmartRecommendation[] = [];
  const alerts: QuoteAlert[] = [];

  const suggestMod = (id: string, reason: string) => {
    if (selectedMods.has(id)) return;
    const m = activeModulesMap.get(id);
    if (!m || m.active === false) return;
    if (recommendations.some((r) => r.targetType === "module" && r.targetId === id)) return;
    recommendations.push({ id: `rec-m-${id}`, targetType: "module", targetId: id, title: m.name, reason });
  };

  const suggestInt = (id: string, reason: string) => {
    if (selectedInts.has(id)) return;
    const it = activeIntegrationsMap.get(id);
    if (!it || it.active === false) return;
    if (recommendations.some((r) => r.targetType === "integration" && r.targetId === id)) return;
    recommendations.push({ id: `rec-i-${id}`, targetType: "integration", targetId: id, title: it.name, reason });
  };

  // Regras de negócio por solução
  if (solution.id === "ecommerce_store" || solution.id === "online_store") {
    suggestMod("mod_payments", "E-commerces precisam de fluxo transacional seguro e conciliação.");
    suggestMod("mod_orders", "Essencial para acompanhar status, separação e entrega de pedidos.");
    suggestMod("mod_inventory", "Evita venda de produtos sem estoque disponível.");
    suggestInt("int_mercadopago", "PIX instantâneo e cartão com confirmação automática por webhook.");
  }

  if (solution.id === "marketplace") {
    suggestMod("mod_users", "Marketplaces operam com múltiplos vendedores e compradores.");
    suggestMod("mod_commissions", "Calcula repasses e comissões por vendedor automaticamente.");
    suggestInt("int_pagarme", "Suporte nativo a split de pagamentos para marketplaces.");
  }

  if (solution.id === "saas_system" || solution.id === "micro_saas" || solution.id === "subscription_platform") {
    suggestMod("mod_billing", "Automatiza ciclos de assinatura, planos e renovações.");
    suggestMod("mod_rbac", "Isola permissões por organização/equipe no modelo SaaS.");
    suggestInt("int_stripe", "Cobrança recorrente global com portal de assinatura.");
  }

  if (solution.id === "erp") {
    suggestMod("mod_cashflow", "Visão consolidada de fluxo de caixa é central em um ERP.");
    suggestMod("mod_inventory", "Sincroniza compras, vendas e saldo de estoque.");
    suggestMod("mod_sales", "Registra pedidos e faturamento diretamente no ERP.");
    suggestMod("mod_analytics_dash", "Indicadores gerenciais para tomada de decisão.");
  }

  if (["android_app", "ios_app", "cross_platform_app"].includes(solution.id)) {
    suggestMod("mod_auth", "Aplicativos mobile exigem autenticação segura de sessão.");
    suggestInt("int_fcm", "Notificações push aumentam retenção em dispositivos móveis.");
    if (input.backend === "none") {
      alerts.push({
        severity: "warning",
        title: "Aplicativo mobile requer backend e APIs",
        message: "Apps Android/iOS precisam de uma camada de API para autenticação e persistência segura.",
      });
    }
  }

  if (solution.categoryId === "ai_automation" || input.needsAi) {
    suggestInt("int_gemini", "Modelo de linguagem multimodal necessário para recursos de IA.");
    suggestMod("mod_rate_limit", "Protege o orçamento de tokens contra uso abusivo.");
    if (!input.infraIds.includes("storage") && ["rag_knowledge", "doc_processing"].includes(solution.id)) {
      alerts.push({
        severity: "info",
        title: "Armazenamento recomendado para documentos de IA",
        message: "Soluções de RAG e processamento de documentos se beneficiam de bucket de arquivos (Storage).",
      });
    }
  }

  // Sugestões da própria solução
  for (const mId of solution.recommendedModules) {
    suggestMod(mId, `Recomendado para projetos do tipo ${solution.name}.`);
  }
  for (const iId of solution.recommendedIntegrations) {
    suggestInt(iId, `Integração frequente em projetos de ${solution.name}.`);
  }

  // Dependências entre módulos selecionados
  for (const mId of input.moduleIds) {
    const mod = activeModulesMap.get(mId);
    if (!mod?.dependsOn) continue;
    for (const dep of mod.dependsOn) {
      if (!selectedMods.has(dep)) {
        const depMod = activeModulesMap.get(dep);
        if (depMod) {
          alerts.push({
            severity: "info",
            title: `Dependência sugerida: ${depMod.name}`,
            message: `O módulo "${mod.name}" normalmente depende de "${depMod.name}".`,
          });
        }
      }
    }
  }

  // Incompatibilidades técnicas
  if (input.infraIds.includes("shared_hosting") && input.infraIds.includes("kubernetes")) {
    alerts.push({
      severity: "warning",
      title: "Incompatibilidade de infraestrutura",
      message: "Hospedagem compartilhada e Kubernetes são modelos opostos. Selecione apenas a infraestrutura adequada ao porte do projeto.",
    });
  }

  if (
    (solution.id === "ios_app" || solution.id === "cross_platform_app") &&
    selectedMods.has("mod_social_login") &&
    !selectedInts.has("int_apple_signin")
  ) {
    alerts.push({
      severity: "warning",
      title: "Diretriz Apple App Store",
      message: "Apps iOS com Login Social precisam oferecer Apple Sign-In para aprovação na App Store.",
    });
  }

  return { recommendations: recommendations.slice(0, 6), alerts };
}

export function calculateEngineeringQuote(
  input: EngineeringQuoteInput,
  config: QuoteAdminConfig = DEFAULT_QUOTE_ADMIN_CONFIG,
): EngineeringQuoteResult {
  const catalog = resolveCatalogWithConfig(config);
  const solution = catalog.solutions.find((s) => s.id === input.solutionId && s.active !== false) ?? catalog.solutions[0];
  const category = catalog.categories.find((c) => c.id === solution.categoryId) ?? catalog.categories[0];

  const activeModulesMap = new Map(catalog.modules.map((m) => [m.id, m]));
  const activeIntegrationsMap = new Map(catalog.integrations.map((i) => [i.id, i]));
  const techMap = new Map(catalog.techOptions.map((t) => [t.id, t]));

  const complexityMult = config.complexityMultipliers[solution.complexity] ?? 1.0;
  const urgencyMult = config.urgencyMultipliers[input.urgency] ?? 1.0;
  const marginMult = 1 + Math.max(0, Math.min(80, config.commercialMarginPercent || 0)) / 100;

  const baseCents = Math.round(solution.baseCents * complexityMult);
  const extraPages = Math.max(0, Math.min(200, Math.round(input.pagesOrScreens || 5)) - 5);
  const volumeCents = extraPages * config.pageExtraCents;

  // Distribuição transparente da base entre Frontend, Backend, Banco de Dados e Design UX/UI
  const isApiOnly = solution.categoryId === "apis_integrations";
  const feShare = isApiOnly ? 0.1 : 0.34;
  const beShare = isApiOnly ? 0.55 : 0.34;
  const dbShare = isApiOnly ? 0.25 : 0.14;
  const uxShare = isApiOnly ? 0.1 : 0.18;

  const feTech = techMap.get(input.frontend);
  const beTech = techMap.get(input.backend);
  const dbTech = techMap.get(input.database);

  const scaleCents =
    input.expectedUsers === "enterprise"
      ? 140000
      : input.expectedUsers === "up_to_50k"
        ? 70000
        : input.expectedUsers === "up_to_5k"
          ? 25000
          : 0;

  const frontendCents = Math.round((baseCents + volumeCents) * feShare) + (feTech?.devImpactCents ?? 0);
  const backendCents =
    Math.round((baseCents + volumeCents) * beShare) +
    (beTech?.devImpactCents ?? 0) +
    (input.needsAutomations ? 65000 : 0) +
    (input.needsAi && solution.categoryId !== "ai_automation" ? 95000 : 0);
  const databaseCents = Math.round((baseCents + volumeCents) * dbShare) + (dbTech?.devImpactCents ?? 0) + scaleCents;
  const designUxCents =
    Math.round((baseCents + volumeCents) * uxShare) +
    (input.responsiveness === "mobile_first" ? 25000 : 0);

  // Deduplicação de módulos: impede cobrança duplicada quando já incluído na solução base
  const includedSet = new Set(solution.includedModules);
  const includedModules: Array<{ id: string; name: string }> = [];
  for (const id of includedSet) {
    const m = activeModulesMap.get(id);
    if (m) includedModules.push({ id: m.id, name: m.name });
  }

  const requestedMods = new Set(input.moduleIds);
  if (input.needsAdminPanel) requestedMods.add("mod_admin_panel");
  if (input.permissionLevels === "rbac") requestedMods.add("mod_rbac");
  if (input.permissionLevels === "multi_tenant") requestedMods.add("mod_adv_rbac");

  const billedModules: Array<{ id: string; name: string; priceCents: number }> = [];
  const deduplicatedModules: Array<{ id: string; name: string; reason: string }> = [];
  let modulesTotalCents = 0;
  let extraDays = 0;

  for (const modId of requestedMods) {
    const mod = activeModulesMap.get(modId);
    if (!mod || mod.active === false) continue;
    if (includedSet.has(modId)) {
      deduplicatedModules.push({
        id: mod.id,
        name: mod.name,
        reason: `Já incluído no pacote base de ${solution.name} (sem cobrança duplicada).`,
      });
      continue;
    }
    billedModules.push({ id: mod.id, name: mod.name, priceCents: mod.priceCents });
    modulesTotalCents += mod.priceCents;
    extraDays += mod.days;
  }

  // Integrações (separa custo de desenvolvimento vs custo recorrente de terceiros)
  const uniqueInts = Array.from(new Set(input.integrationIds));
  const integrations: EngineeringQuoteResult["integrations"] = [];
  const externalRecurringNotes: string[] = [];
  let integrationsTotalCents = 0;

  for (const intId of uniqueInts) {
    const it = activeIntegrationsMap.get(intId);
    if (!it || it.active === false) continue;
    integrations.push({
      id: it.id,
      name: it.name,
      devCostCents: it.devCostCents,
      externalRecurringHint: it.externalRecurringHint,
      implementationType: it.implementationType,
    });
    integrationsTotalCents += it.devCostCents;
    extraDays += it.days;
    externalRecurringNotes.push(`${it.name}: ${it.externalRecurringHint}`);
  }

  // Infraestrutura e implantação
  let infraCents = input.includeDeploy ? config.deployServiceCents : 0;
  for (const infraId of Array.from(new Set(input.infraIds))) {
    const opt = techMap.get(infraId);
    if (!opt || opt.category !== "infra") continue;
    infraCents += opt.devImpactCents;
    extraDays += opt.daysImpact;
    if (opt.infraMonthlyHint) {
      externalRecurringNotes.push(`${opt.label}: ${opt.infraMonthlyHint}`);
    }
  }

  // Segurança
  const securityCents =
    input.securityLevel === "enterprise" ? 140000 : input.securityLevel === "enhanced" ? 65000 : 0;
  if (input.securityLevel === "enterprise") extraDays += 4;
  else if (input.securityLevel === "enhanced") extraDays += 2;

  // Testes e homologação (QA)
  const engineeringCore =
    frontendCents + backendCents + databaseCents + designUxCents + modulesTotalCents + integrationsTotalCents + infraCents + securityCents;
  const qaCents = input.includeQa ? Math.round((engineeringCore * (config.qaPercent || 10)) / 100) : 0;
  if (input.includeQa) extraDays += Math.max(2, Math.ceil(solution.baseDays * 0.15));

  // Manutenção e suporte (recorrente mensal opcional)
  const monthlyRecurringCents =
    (input.includeMaintenance ? config.maintenanceMonthlyCents : 0) +
    (input.includeSupport ? config.supportMonthlyCents : 0);

  // Aplicação da margem interna (nunca exibida) e multiplicador de prazo
  const scaleFactor = urgencyMult * marginMult;
  const applyFactor = (v: number) => Math.round(v * scaleFactor);

  const breakdown: QuoteBreakdownItem[] = [
    { id: "frontend", label: "Desenvolvimento Frontend", amountCents: applyFactor(frontendCents), note: feTech?.label },
    { id: "backend", label: "Desenvolvimento Backend", amountCents: applyFactor(backendCents), note: beTech?.label },
    { id: "database", label: "Banco de Dados & Modelagem", amountCents: applyFactor(databaseCents), note: dbTech?.label },
    { id: "design_ux", label: "Design e Experiência do Usuário (UX/UI)", amountCents: applyFactor(designUxCents) },
    { id: "modules", label: "Módulos Adicionais", amountCents: applyFactor(modulesTotalCents), note: `${billedModules.length} módulo(s) extra(s)` },
    { id: "integrations", label: "Integrações e APIs", amountCents: applyFactor(integrationsTotalCents), note: `${integrations.length} integração(ões)` },
    { id: "infra", label: "Infraestrutura e Implantação", amountCents: applyFactor(infraCents) },
    { id: "security", label: "Segurança e Compliance", amountCents: applyFactor(securityCents) },
    { id: "qa", label: "Testes e Homologação (QA)", amountCents: applyFactor(qaCents) },
    {
      id: "maintenance_support",
      label: "Manutenção e Suporte (Opcional Mensal)",
      amountCents: monthlyRecurringCents,
      recurring: true,
      note: monthlyRecurringCents > 0 ? "Valor mensal recorrente" : "Não contratado",
    },
  ];

  const subtotalCents = breakdown.filter((b) => !b.recurring).reduce((acc, b) => acc + b.amountCents, 0);
  const appliedDiscountPct = Math.max(0, Math.min(config.maxAuthorizedDiscountPercent, Number(input.discountPercent || 0)));
  const discountCents = Math.round((subtotalCents * appliedDiscountPct) / 100);
  const totalInvestmentCents = Math.max(0, subtotalCents - discountCents);

  const minEstimateCents = Math.round(totalInvestmentCents * 0.94);
  const maxEstimateCents = Math.round(totalInvestmentCents * 1.08);

  const rawDays = solution.baseDays + extraDays + Math.ceil(extraPages / 3) + (feTech?.daysImpact ?? 0) + (beTech?.daysImpact ?? 0) + (dbTech?.daysImpact ?? 0);
  const estimatedDays =
    input.urgency === "express"
      ? Math.max(3, Math.ceil(rawDays * 0.65))
      : input.urgency === "priority"
        ? Math.max(4, Math.ceil(rawDays * 0.82))
        : rawDays;

  // Etapas de desenvolvimento (investimento por etapa soma 100% do total)
  const s1 = Math.round(totalInvestmentCents * 0.15);
  const s2 = Math.round(totalInvestmentCents * 0.2);
  const s3 = Math.round(totalInvestmentCents * 0.35);
  const s4 = Math.round(totalInvestmentCents * 0.18);
  const s5 = Math.max(0, totalInvestmentCents - s1 - s2 - s3 - s4);

  const stages: ProposalStage[] = [
    { step: 1, name: "Descoberta, Arquitetura & Modelagem", days: Math.max(1, Math.round(estimatedDays * 0.15)), investmentCents: s1, deliverable: "Especificação técnica, arquitetura de dados e cronograma." },
    { step: 2, name: "Design UX/UI & Prototipação", days: Math.max(1, Math.round(estimatedDays * 0.2)), investmentCents: s2, deliverable: "Fluxos, telas responsivas e validação visual." },
    { step: 3, name: "Desenvolvimento Core & Módulos", days: Math.max(2, Math.round(estimatedDays * 0.35)), investmentCents: s3, deliverable: "Frontend, backend, banco de dados e módulos funcionais." },
    { step: 4, name: "Integrações, APIs & Segurança", days: Math.max(1, Math.round(estimatedDays * 0.18)), investmentCents: s4, deliverable: "Conexões externas, webhooks, controle de acesso e proteção." },
    { step: 5, name: "QA, Homologação & Implantação", days: Math.max(1, Math.round(estimatedDays * 0.12)), investmentCents: s5, deliverable: "Testes ponta a ponta, publicação e entrega assistida." },
  ];

  const deliverables = [
    ...solution.deliverables,
    ...billedModules.map((m) => `Módulo: ${m.name}`),
    ...integrations.map((i) => `Integração: ${i.name} (${i.implementationType})`),
  ];

  const recommendedStack = Array.from(
    new Set(
      [feTech?.label, beTech?.label, dbTech?.label, ...input.infraIds.map((id) => techMap.get(id)?.label)].filter(
        (v): v is string => Boolean(v),
      ),
    ),
  );

  const { recommendations, alerts } = buildSmartRecommendations(input, solution, activeModulesMap, activeIntegrationsMap);

  return {
    solutionId: solution.id,
    solutionName: solution.name,
    categoryName: category.name,
    complexity: solution.complexity,
    breakdown,
    includedModules,
    billedModules,
    deduplicatedModules,
    integrations,
    subtotalCents,
    discountCents,
    totalInvestmentCents,
    minEstimateCents,
    maxEstimateCents,
    monthlyRecurringCents,
    externalRecurringNotes,
    estimatedDays,
    stages,
    deliverables,
    recommendedStack,
    recommendations,
    alerts,
    validityDays: config.proposalValidityDays,
    commercialTerms: config.commercialTerms,
    warrantyAndSupportTerms: config.warrantyAndSupportTerms,
  };
}

// --- Compatibilidade retroativa com chamadas v1 ---
export type SoftwareProjectType =
  | "landing_page"
  | "institutional_site"
  | "ecommerce_store"
  | "saas_system"
  | "api_integration"
  | "bot_automation";

export type SoftwareAddonId =
  | "auth_rbac"
  | "pix_checkout"
  | "admin_dashboard"
  | "ai_bot"
  | "deploy_domain"
  | "seo_analytics";

export function listSoftwareOptions() {
  const legacyIds = new Set(["landing_page", "institutional_site", "ecommerce_store", "saas_system", "api_integration", "bot_automation"]);
  return {
    projects: SOLUTIONS_CATALOG.filter((s) => legacyIds.has(s.id)).map((s) => ({
      id: s.id as SoftwareProjectType,
      label: s.name,
      baseCents: s.baseCents,
      baseDays: s.baseDays,
    })),
    addons: [
      { id: "auth_rbac" as SoftwareAddonId, label: "Login + Permissões por Perfil (RBAC)", cents: 75000, days: 3 },
      { id: "pix_checkout" as SoftwareAddonId, label: "Pagamento PIX + Cartão com Webhook", cents: 85000, days: 4 },
      { id: "admin_dashboard" as SoftwareAddonId, label: "Painel Administrativo Gerenciável", cents: 110000, days: 5 },
      { id: "ai_bot" as SoftwareAddonId, label: "Bot de Suporte Inteligente no Site", cents: 75000, days: 3 },
      { id: "deploy_domain" as SoftwareAddonId, label: "Deploy em Produção + Domínio & SSL", cents: 45000, days: 1 },
      { id: "seo_analytics" as SoftwareAddonId, label: "SEO Técnico + Métricas de Conversão", cents: 40000, days: 2 },
    ],
  };
}

export function calculateSoftwareQuote(legacy: {
  projectType: SoftwareProjectType;
  addons?: SoftwareAddonId[];
  urgency?: SoftwareUrgency;
  pagesOrEndpoints?: number;
}) {
  const addons = legacy.addons ?? [];
  const moduleIds: string[] = [];
  const integrationIds: string[] = [];
  if (addons.includes("auth_rbac")) moduleIds.push("mod_rbac");
  if (addons.includes("admin_dashboard")) moduleIds.push("mod_admin_panel");
  if (addons.includes("pix_checkout")) integrationIds.push("int_mercadopago");
  const res = calculateEngineeringQuote({
    solutionId: legacy.projectType,
    pagesOrScreens: legacy.pagesOrEndpoints ?? 5,
    expectedUsers: "up_to_5k",
    needsAdminPanel: addons.includes("admin_dashboard"),
    permissionLevels: addons.includes("auth_rbac") ? "rbac" : "basic",
    needsAutomations: false,
    needsAi: addons.includes("ai_bot"),
    responsiveness: "responsive",
    moduleIds,
    integrationIds,
    frontend: "nextjs",
    backend: "nodejs",
    database: "postgresql",
    infraIds: ["cloud", "cdn"],
    securityLevel: "standard",
    urgency: legacy.urgency ?? "standard",
    includeDeploy: addons.includes("deploy_domain"),
    includeMaintenance: false,
    includeSupport: false,
    includeQa: true,
  });
  const deliverables = [...res.deliverables];
  if (addons.includes("ai_bot")) deliverables.push("Bot de Suporte Inteligente no Site");
  if (addons.includes("pix_checkout")) deliverables.push("Pagamento PIX + Cartão com Webhook");
  return { ...res, deliverables };
}
