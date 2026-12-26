export type ComplexityLevel = "baixa" | "media" | "alta" | "enterprise";

export type SolutionCategoryId =
  | "web_platforms"
  | "enterprise_systems"
  | "digital_products"
  | "apis_integrations"
  | "ai_automation";

export type ModuleGroupId =
  | "management"
  | "finance"
  | "operations"
  | "ux"
  | "analytics"
  | "security";

export type IntegrationGroupId =
  | "payments"
  | "communication"
  | "maps"
  | "auth_infra"
  | "ai_providers"
  | "other_services";

export type SolutionItem = {
  id: string;
  categoryId: SolutionCategoryId;
  name: string;
  description: string;
  complexity: ComplexityLevel;
  baseCents: number;
  baseDays: number;
  includedModules: string[];
  recommendedModules: string[];
  recommendedIntegrations: string[];
  defaultStack: {
    frontend: string;
    backend: string;
    database: string;
    infra: string[];
  };
  deliverables: string[];
  active?: boolean;
};

export type FunctionalModuleItem = {
  id: string;
  groupId: ModuleGroupId;
  name: string;
  description: string;
  purpose: string;
  complexity: ComplexityLevel;
  priceCents: number;
  days: number;
  dependsOn?: string[];
  active?: boolean;
};

export type ExternalIntegrationItem = {
  id: string;
  groupId: IntegrationGroupId;
  name: string;
  description: string;
  complexity: ComplexityLevel;
  implementationType: "API REST" | "Webhook + SDK" | "OAuth 2.0" | "SDK / Cloud" | "Streaming / RPC";
  devCostCents: number;
  days: number;
  externalRecurringHint: string;
  dependencies?: string[];
  technicalNotes: string;
  active?: boolean;
};

export type TechOption = {
  id: string;
  label: string;
  category: "frontend" | "backend" | "database" | "infra";
  devImpactCents: number;
  infraMonthlyHint?: string;
  daysImpact: number;
  note: string;
};

export const SOLUTION_CATEGORIES: Array<{
  id: SolutionCategoryId;
  code: string;
  name: string;
  subtitle: string;
}> = [
  {
    id: "web_platforms",
    code: "A",
    name: "Sites e Plataformas Web",
    subtitle: "Institucionais, lojas virtuais, marketplaces, portais e áreas de membros.",
  },
  {
    id: "enterprise_systems",
    code: "B",
    name: "Sistemas e Aplicações Empresariais",
    subtitle: "ERP, CRM, PDV, estoque, financeiro, RH, chamados e dashboards gerenciais.",
  },
  {
    id: "digital_products",
    code: "C",
    name: "Aplicações e Produtos Digitais",
    subtitle: "SaaS, Micro-SaaS, PWA, aplicativos mobile, desktop e sistemas offline-first.",
  },
  {
    id: "apis_integrations",
    code: "D",
    name: "APIs e Infraestrutura de Integração",
    subtitle: "REST, GraphQL, WebSocket, webhooks, OAuth, gateway, middleware e microsserviços.",
  },
  {
    id: "ai_automation",
    code: "E",
    name: "Inteligência Artificial e Automação",
    subtitle: "Chatbots, agentes de IA, RAG, busca inteligente, documentos e automação comercial.",
  },
];

export const MODULE_GROUPS: Array<{ id: ModuleGroupId; name: string; subtitle: string }> = [
  { id: "management", name: "Gestão e Administração", subtitle: "Painéis, usuários, RBAC, equipes e cadastros base." },
  { id: "finance", name: "Financeiro e Comercial", subtitle: "Fluxo de caixa, faturamento, pagamentos e comissões." },
  { id: "operations", name: "Operação", subtitle: "Estoque, pedidos, entregas, agendamentos, OS e auditoria." },
  { id: "ux", name: "Experiência do Usuário", subtitle: "Autenticação, perfil, busca avançada, filtros e chat." },
  { id: "analytics", name: "Relatórios e Inteligência", subtitle: "Dashboards analíticos, exportações PDF/Excel e KPIs." },
  { id: "security", name: "Segurança", subtitle: "MFA, sessões, criptografia, rate limiting e backups." },
];

export const INTEGRATION_GROUPS: Array<{ id: IntegrationGroupId; name: string; subtitle: string }> = [
  { id: "payments", name: "Pagamentos", subtitle: "Gateways de checkout, PIX, cartão e recorrência." },
  { id: "communication", name: "Comunicação", subtitle: "WhatsApp, e-mail transacional, SMS e push." },
  { id: "maps", name: "Mapas e Localização", subtitle: "Geolocalização, endereços e rotas." },
  { id: "auth_infra", name: "Autenticação e Infraestrutura", subtitle: "OAuth social, cloud, banco gerenciado e edge." },
  { id: "ai_providers", name: "Inteligência Artificial", subtitle: "LLMs, embeddings, transcrição e geração de mídia." },
  { id: "other_services", name: "Outros Serviços", subtitle: "ERPs, CRMs, sistemas fiscais e assinatura digital." },
];

function sol(
  id: string,
  categoryId: SolutionCategoryId,
  name: string,
  description: string,
  complexity: ComplexityLevel,
  baseCents: number,
  baseDays: number,
  includedModules: string[] = [],
  recommendedModules: string[] = [],
  recommendedIntegrations: string[] = [],
): SolutionItem {
  const stackMap: Record<SolutionCategoryId, SolutionItem["defaultStack"]> = {
    web_platforms: { frontend: "nextjs", backend: "nodejs", database: "postgresql", infra: ["cloud", "cdn"] },
    enterprise_systems: { frontend: "nextjs", backend: "nodejs", database: "postgresql", infra: ["cloud", "backup", "monitoring"] },
    digital_products: { frontend: "react", backend: "nestjs", database: "supabase", infra: ["cloud", "cdn", "monitoring"] },
    apis_integrations: { frontend: "html_js", backend: "nodejs", database: "postgresql", infra: ["cloud", "monitoring"] },
    ai_automation: { frontend: "nextjs", backend: "python", database: "supabase", infra: ["cloud", "storage", "monitoring"] },
  };
  return {
    id,
    categoryId,
    name,
    description,
    complexity,
    baseCents,
    baseDays,
    includedModules,
    recommendedModules,
    recommendedIntegrations,
    defaultStack: stackMap[categoryId],
    deliverables: [
      `Arquitetura técnica e código-fonte de ${name}`,
      "Interface responsiva (desktop, tablet e mobile)",
      "Validação de dados, tratamento de erros e logs estruturados",
      "Documentação técnica e entrega homologada",
    ],
    active: true,
  };
}

export const SOLUTIONS_CATALOG: SolutionItem[] = [
  // A. Sites e plataformas web (24)
  sol("institutional_site", "web_platforms", "Site Institucional", "Presença corporativa multipáginas com SEO técnico e captação de leads.", "baixa", 220000, 10, [], ["mod_search", "mod_notifications"], ["int_resend"]),
  sol("landing_page", "web_platforms", "Landing Page", "Página de alta conversão focada em campanha, oferta e captura.", "baixa", 120000, 5, [], ["mod_analytics_dash"], ["int_whatsapp"]),
  sol("commercial_site", "web_platforms", "Site Comercial", "Vitrine de serviços/produtos com foco em geração de oportunidades.", "baixa", 260000, 12, [], ["mod_customers", "mod_search"], ["int_whatsapp", "int_resend"]),
  sol("corporate_site", "web_platforms", "Site Corporativo", "Portal institucional completo com múltiplas áreas e governança editorial.", "media", 380000, 16, ["mod_admin_panel"], ["mod_users", "mod_rbac"], ["int_cloudflare"]),
  sol("portfolio", "web_platforms", "Portfólio Profissional", "Apresentação visual de projetos, cases e contato direto.", "baixa", 140000, 6, [], ["mod_filters"], ["int_resend"]),
  sol("blog", "web_platforms", "Blog", "Publicação de artigos com categorias, busca e SEO estruturado.", "baixa", 190000, 8, ["mod_categories"], ["mod_comments", "mod_search"], ["int_cloudflare"]),
  sol("news_portal", "web_platforms", "Portal de Notícias", "Alto volume editorial, destaques, colunas e moderação.", "media", 420000, 18, ["mod_admin_panel", "mod_categories"], ["mod_users", "mod_comments", "mod_search"], ["int_cloudflare"]),
  sol("content_portal", "web_platforms", "Portal de Conteúdo", "Hub multimídia com trilhas, busca avançada e curadoria.", "media", 390000, 16, ["mod_admin_panel", "mod_categories"], ["mod_auth", "mod_favorites", "mod_search"], ["int_supabase"]),
  sol("digital_catalog", "web_platforms", "Catálogo Digital", "Exposição organizada de produtos com filtros e pedido via WhatsApp.", "baixa", 250000, 10, ["mod_products", "mod_categories"], ["mod_filters", "mod_favorites"], ["int_whatsapp"]),
  sol("business_directory", "web_platforms", "Diretório de Empresas", "Guia pesquisável de empresas com perfil, categorias e avaliações.", "media", 440000, 18, ["mod_admin_panel", "mod_categories", "mod_search"], ["mod_reviews", "mod_filters"], ["int_gmaps"]),
  sol("marketplace", "web_platforms", "Marketplace", "Plataforma multi-vendedores com split/comissões, catálogo e pedidos.", "enterprise", 980000, 38, ["mod_admin_panel", "mod_products", "mod_orders", "mod_auth"], ["mod_users", "mod_commissions", "mod_payments", "mod_reviews"], ["int_mercadopago", "int_stripe"]),
  sol("ecommerce_store", "web_platforms", "E-commerce", "Operação completa de comércio eletrônico com checkout, frete e gestão.", "alta", 450000, 18, ["mod_admin_panel", "mod_products", "mod_orders"], ["mod_payments", "mod_inventory", "mod_auth", "mod_filters"], ["int_mercadopago", "int_resend"]),
  sol("online_store", "web_platforms", "Loja Virtual", "Loja enxuta pronta para vender produtos físicos ou digitais.", "media", 390000, 15, ["mod_admin_panel", "mod_products", "mod_orders"], ["mod_payments", "mod_inventory"], ["int_mercadopago"]),
  sol("members_area", "web_platforms", "Área de Membros", "Conteúdo exclusivo protegido por login, planos e níveis de acesso.", "media", 460000, 18, ["mod_auth", "mod_exclusive_area"], ["mod_payments", "mod_rbac", "mod_notifications"], ["int_stripe", "int_resend"]),
  sol("subscription_platform", "web_platforms", "Plataforma de Assinaturas", "Cobrança recorrente, gestão de planos e controle de acesso automático.", "alta", 580000, 22, ["mod_auth", "mod_payments", "mod_exclusive_area"], ["mod_billing", "mod_finance_reports", "mod_rbac"], ["int_stripe", "int_asaas"]),
  sol("educational_platform", "web_platforms", "Plataforma Educacional", "Cursos, aulas, materiais complementares e acompanhamento de alunos.", "alta", 620000, 24, ["mod_auth", "mod_admin_panel", "mod_exclusive_area"], ["mod_payments", "mod_reviews", "mod_notifications"], ["int_mercadopago", "int_resend"]),
  sol("lms", "web_platforms", "LMS (Gestão de Aprendizagem)", "Trilhas, provas, certificados, progresso por aluno e turmas.", "enterprise", 780000, 30, ["mod_auth", "mod_admin_panel", "mod_rbac", "mod_exclusive_area"], ["mod_pdf_export", "mod_analytics_dash", "mod_notifications"], ["int_aws", "int_resend"]),
  sol("client_portal", "web_platforms", "Portal do Cliente", "Acompanhamento de pedidos, faturas, documentos e chamados pelo cliente.", "media", 420000, 16, ["mod_auth", "mod_exclusive_area"], ["mod_orders", "mod_billing", "mod_internal_chat"], ["int_resend"]),
  sol("intranet", "web_platforms", "Intranet", "Ambiente corporativo interno para comunicados, documentos e equipes.", "media", 480000, 20, ["mod_auth", "mod_users", "mod_teams", "mod_rbac"], ["mod_notifications", "mod_audit_logs"], ["int_google_oauth"]),
  sol("scheduling_platform", "web_platforms", "Plataforma de Agendamentos", "Agenda online por profissional/serviço com confirmações automáticas.", "media", 440000, 18, ["mod_scheduling", "mod_auth"], ["mod_payments", "mod_notifications", "mod_customers"], ["int_whatsapp", "int_resend"]),
  sol("booking_platform", "web_platforms", "Plataforma de Reservas", "Reservas por disponibilidade, calendário, regras de tarifa e confirmação.", "alta", 560000, 22, ["mod_bookings", "mod_auth", "mod_admin_panel"], ["mod_payments", "mod_notifications", "mod_reviews"], ["int_stripe", "int_gmaps"]),
  sol("real_estate_platform", "web_platforms", "Plataforma Imobiliária", "Portfólio de imóveis com filtros avançados, mapa e captação de visitas.", "alta", 540000, 22, ["mod_admin_panel", "mod_filters", "mod_search"], ["mod_favorites", "mod_scheduling", "mod_customers"], ["int_gmaps", "int_whatsapp"]),
  sol("classifieds_platform", "web_platforms", "Plataforma de Classificados", "Anúncios publicados por usuários, moderação, destaques e contato.", "alta", 590000, 24, ["mod_auth", "mod_admin_panel", "mod_search", "mod_filters"], ["mod_payments", "mod_internal_chat", "mod_favorites"], ["int_mercadopago", "int_gmaps"]),
  sol("community_platform", "web_platforms", "Plataforma de Comunidades", "Fóruns, perfis, tópicos, interações e moderação de membros.", "alta", 560000, 22, ["mod_auth", "mod_profile", "mod_comments"], ["mod_internal_chat", "mod_notifications", "mod_rbac"], ["int_fcm", "int_resend"]),

  // B. Sistemas e aplicações empresariais (20)
  sol("erp", "enterprise_systems", "ERP", "Gestão empresarial integrada: financeiro, estoque, vendas, compras e relatórios.", "enterprise", 1150000, 45, ["mod_admin_panel", "mod_users", "mod_rbac"], ["mod_inventory", "mod_sales", "mod_cashflow", "mod_ap", "mod_ar", "mod_analytics_dash"], ["int_fiscal", "int_asaas"]),
  sol("crm", "enterprise_systems", "CRM", "Funil de vendas, histórico de clientes, tarefas comerciais e metas.", "alta", 620000, 24, ["mod_admin_panel", "mod_customers", "mod_tasks"], ["mod_sales", "mod_analytics_dash", "mod_notifications"], ["int_whatsapp", "int_resend"]),
  sol("pdv", "enterprise_systems", "PDV (Ponto de Venda)", "Frente de caixa rápida, leitor de código de barras, vendas e fechamento.", "alta", 640000, 24, ["mod_products", "mod_sales", "mod_inventory"], ["mod_cashflow", "mod_payments", "mod_rbac"], ["int_mercadopago", "int_fiscal"]),
  sol("inventory_system", "enterprise_systems", "Sistema de Estoque", "Entradas, saídas, inventário, alertas de mínimo e rastreabilidade.", "media", 440000, 18, ["mod_admin_panel", "mod_products", "mod_inventory"], ["mod_suppliers", "mod_activity_history", "mod_excel_export"], ["int_erp_ext"]),
  sol("financial_system", "enterprise_systems", "Sistema Financeiro", "Contas a pagar/receber, fluxo de caixa, conciliação e DRE gerencial.", "alta", 580000, 22, ["mod_admin_panel", "mod_ap", "mod_ar", "mod_cashflow"], ["mod_expenses", "mod_finance_reports", "mod_pdf_export"], ["int_asaas"]),
  sol("commercial_mgmt", "enterprise_systems", "Sistema de Gestão Comercial", "Orçamentos, pedidos, vendas, clientes e comissões da equipe.", "alta", 640000, 25, ["mod_admin_panel", "mod_customers", "mod_sales", "mod_orders"], ["mod_commissions", "mod_analytics_dash", "mod_pdf_export"], ["int_whatsapp", "int_mercadopago"]),
  sol("hr_system", "enterprise_systems", "Sistema de RH", "Gestão de colaboradores, equipes, documentos, férias e permissões.", "alta", 600000, 24, ["mod_admin_panel", "mod_users", "mod_teams", "mod_rbac"], ["mod_audit_logs", "mod_documents", "mod_pdf_export"], ["int_digital_sign"]),
  sol("service_desk", "enterprise_systems", "Sistema de Atendimento", "Filas de atendimento, histórico do cliente e SLA operacional.", "media", 520000, 20, ["mod_admin_panel", "mod_customers", "mod_notifications"], ["mod_internal_chat", "mod_rbac", "mod_analytics_dash"], ["int_whatsapp", "int_resend"]),
  sol("ticketing_system", "enterprise_systems", "Sistema de Chamados e Tickets", "Abertura por protocolo, filas, anexos, SLA e pesquisa de satisfação.", "media", 490000, 19, ["mod_admin_panel", "mod_notifications", "mod_activity_history"], ["mod_rbac", "mod_analytics_dash", "mod_auth"], ["int_resend", "int_whatsapp"]),
  sol("service_orders", "enterprise_systems", "Sistema de Ordens de Serviço", "Abertura, execução técnica, peças, aprovação do cliente e faturamento.", "media", 520000, 20, ["mod_admin_panel", "mod_service_orders", "mod_customers"], ["mod_inventory", "mod_billing", "mod_pdf_export"], ["int_whatsapp"]),
  sol("user_mgmt_system", "enterprise_systems", "Sistema de Gestão de Usuários", "Diretório centralizado de contas, perfis, RBAC e trilha de auditoria.", "media", 360000, 14, ["mod_users", "mod_permissions", "mod_rbac"], ["mod_mfa", "mod_sessions", "mod_audit_logs"], ["int_google_oauth"]),
  sol("document_issuance", "enterprise_systems", "Sistema de Emissão de Documentos", "Geração padronizada de documentos, contratos, recibos e PDFs oficiais.", "media", 420000, 16, ["mod_documents", "mod_pdf_export"], ["mod_customers", "mod_audit_logs", "mod_rbac"], ["int_digital_sign"]),
  sol("supplier_mgmt", "enterprise_systems", "Sistema de Gestão de Fornecedores", "Homologação, cotações, compras e histórico de fornecimento.", "media", 410000, 16, ["mod_admin_panel", "mod_suppliers"], ["mod_ap", "mod_inventory", "mod_excel_export"], ["int_resend"]),
  sol("client_mgmt", "enterprise_systems", "Sistema de Gestão de Clientes", "Base unificada de clientes, histórico de interações e segmentação.", "media", 390000, 15, ["mod_admin_panel", "mod_customers"], ["mod_activity_history", "mod_search", "mod_excel_export"], ["int_whatsapp"]),
  sol("sales_mgmt", "enterprise_systems", "Sistema de Gestão de Vendas", "Controle de vendas, metas, descontos, comissões e desempenho.", "media", 480000, 18, ["mod_admin_panel", "mod_sales"], ["mod_commissions", "mod_analytics_dash", "mod_finance_reports"], ["int_mercadopago"]),
  sol("reports_kpi_system", "enterprise_systems", "Sistema de Relatórios e Indicadores", "Consolidação de dados, KPIs executivos e exportação automatizada.", "media", 460000, 18, ["mod_analytics_dash", "mod_charts", "mod_kpis"], ["mod_pdf_export", "mod_excel_export", "mod_realtime_monitor"], ["int_supabase"]),
  sol("admin_system", "enterprise_systems", "Sistema Administrativo", "Backoffice sob medida para rotinas internas, cadastros e controles.", "media", 440000, 17, ["mod_admin_panel", "mod_users", "mod_rbac"], ["mod_audit_logs", "mod_backup"], ["int_resend"]),
  sol("exec_dashboard", "enterprise_systems", "Dashboard Gerencial", "Painel executivo em tempo real com indicadores financeiros e operacionais.", "media", 380000, 14, ["mod_analytics_dash", "mod_charts", "mod_kpis"], ["mod_realtime_monitor", "mod_custom_reports"], ["int_supabase"]),
  sol("business_automation", "enterprise_systems", "Sistema de Automação Empresarial", "Orquestração de fluxos, aprovações, alertas e rotinas recorrentes.", "alta", 560000, 22, ["mod_admin_panel", "mod_activity_history"], ["mod_notifications", "mod_audit_logs", "mod_tasks"], ["int_whatsapp", "int_resend"]),
  sol("custom_software", "enterprise_systems", "Software Personalizado", "Arquitetura desenhada integralmente para regras de negócio exclusivas.", "alta", 680000, 26, ["mod_admin_panel", "mod_auth"], ["mod_rbac", "mod_analytics_dash", "mod_audit_logs"], ["int_supabase"]),

  // C. Aplicações e produtos digitais (14)
  sol("web_app", "digital_products", "Aplicação Web", "Aplicação interativa moderna com backend estruturado e banco relacional.", "media", 480000, 18, ["mod_auth"], ["mod_admin_panel", "mod_notifications", "mod_search"], ["int_supabase"]),
  sol("pwa", "digital_products", "PWA (Progressive Web App)", "App instalável no celular via navegador, rápido e com cache inteligente.", "media", 520000, 20, ["mod_auth"], ["mod_notifications", "mod_profile"], ["int_fcm", "int_cloudflare"]),
  sol("android_app", "digital_products", "Aplicativo Android", "App nativo/compilado para Android com API, autenticação e publicação.", "alta", 780000, 30, ["mod_auth"], ["mod_notifications", "mod_profile", "mod_payments"], ["int_fcm", "int_google_oauth"]),
  sol("ios_app", "digital_products", "Aplicativo iOS", "App para iPhone/iPad preparado para diretrizes da App Store.", "alta", 820000, 32, ["mod_auth"], ["mod_notifications", "mod_profile", "mod_payments"], ["int_apple_signin", "int_fcm"]),
  sol("cross_platform_app", "digital_products", "Aplicativo Multiplataforma", "Base única para Android e iOS com backend e APIs integradas.", "enterprise", 1050000, 38, ["mod_auth"], ["mod_notifications", "mod_payments", "mod_admin_panel"], ["int_fcm", "int_google_oauth", "int_apple_signin"]),
  sol("desktop_app", "digital_products", "Aplicação Desktop", "Software instalável multiplataforma com acesso local e alta velocidade.", "alta", 680000, 26, [], ["mod_auth", "mod_backup", "mod_audit_logs"], ["int_supabase"]),
  sol("windows_software", "digital_products", "Software Windows", "Aplicação Windows com instalador dedicado, banco local e impressão.", "alta", 650000, 25, [], ["mod_auth", "mod_backup", "mod_rbac"], ["int_fiscal"]),
  sol("hybrid_app", "digital_products", "Aplicação Híbrida", "Experiência unificada web + mobile compartilhando regras de negócio.", "alta", 740000, 28, ["mod_auth"], ["mod_notifications", "mod_profile", "mod_admin_panel"], ["int_fcm"]),
  sol("saas_system", "digital_products", "Plataforma SaaS", "Software como serviço multi-tenant com planos, assinaturas e governança.", "enterprise", 850000, 32, ["mod_auth", "mod_admin_panel", "mod_rbac"], ["mod_payments", "mod_billing", "mod_analytics_dash", "mod_audit_logs"], ["int_stripe", "int_supabase", "int_resend"]),
  sol("micro_saas", "digital_products", "Micro-SaaS", "Produto digital enxuto, focado em nicho, pronto para validar e escalar.", "media", 460000, 18, ["mod_auth"], ["mod_payments", "mod_analytics_dash"], ["int_stripe", "int_supabase"]),
  sol("multi_company_system", "digital_products", "Sistema Multiempresa", "Isolamento por empresa/filial com visão consolidada e permissões.", "enterprise", 880000, 34, ["mod_admin_panel", "mod_users", "mod_rbac"], ["mod_audit_logs", "mod_analytics_dash", "mod_finance_reports"], ["int_supabase"]),
  sol("multi_user_platform", "digital_products", "Plataforma Multiusuário", "Colaboração simultânea com perfis distintos e controle de acesso.", "alta", 620000, 24, ["mod_auth", "mod_users", "mod_rbac"], ["mod_notifications", "mod_activity_history"], ["int_supabase"]),
  sol("realtime_app", "digital_products", "Aplicação em Tempo Real", "Atualizações instantâneas via WebSockets, presença e eventos ao vivo.", "alta", 690000, 26, ["mod_auth"], ["mod_realtime_monitor", "mod_internal_chat", "mod_notifications"], ["int_supabase", "int_cloudflare"]),
  sol("offline_first_system", "digital_products", "Sistema Offline-First", "Opera sem internet com fila local e sincronização automática segura.", "enterprise", 840000, 32, ["mod_backup"], ["mod_auth", "mod_activity_history", "mod_audit_logs"], ["int_supabase"]),

  // D. APIs e infraestrutura de integração (16)
  sol("api_rest", "apis_integrations", "API REST", "Endpoints RESTful tipados, versionados, documentados e protegidos.", "media", 220000, 9, [], ["mod_rate_limit", "mod_audit_logs"], ["int_supabase"]),
  sol("api_graphql", "apis_integrations", "API GraphQL", "Schema fortemente tipado, resolvers otimizados e controle de profundidade.", "alta", 320000, 13, [], ["mod_rate_limit", "mod_rbac"], ["int_supabase"]),
  sol("api_websocket", "apis_integrations", "API WebSocket", "Comunicação bidirecional persistente para eventos em tempo real.", "alta", 340000, 14, [], ["mod_sessions", "mod_realtime_monitor"], ["int_cloudflare"]),
  sol("api_soap", "apis_integrations", "API SOAP", "Serviços XML/WSDL padronizados para integração corporativa ou fiscal.", "alta", 360000, 15, [], ["mod_encryption", "mod_audit_logs"], ["int_fiscal"]),
  sol("custom_api", "apis_integrations", "Desenvolvimento de API Própria", "Camada de API sob medida para sustentar web, mobile e parceiros.", "media", 280000, 12, [], ["mod_rate_limit", "mod_rbac", "mod_audit_logs"], ["int_supabase"]),
  sol("api_integration", "apis_integrations", "Integração entre Sistemas", "Conector confiável entre plataformas com filas, retries e logs.", "media", 240000, 10, [], ["mod_audit_logs", "mod_realtime_monitor"], ["int_erp_ext"]),
  sol("legacy_integration", "apis_integrations", "Integração com Sistemas Legados", "Adaptador seguro para bancos antigos, arquivos ou APIs legadas.", "alta", 380000, 16, [], ["mod_audit_logs", "mod_backup"], ["int_erp_ext"]),
  sol("webhooks_infra", "apis_integrations", "Webhooks", "Recepção e disparo com assinatura HMAC, idempotência e reprocessamento.", "baixa", 160000, 6, [], ["mod_rate_limit", "mod_audit_logs"], ["int_mercadopago"]),
  sol("oauth_auth", "apis_integrations", "Autenticação OAuth", "Fluxo OAuth 2.0 / OIDC completo com refresh tokens e revogação.", "media", 240000, 9, ["mod_sessions"], ["mod_mfa", "mod_audit_logs"], ["int_google_oauth"]),
  sol("third_party_apis", "apis_integrations", "Integração com APIs de Terceiros", "Consumo resiliente de APIs externas com cache e fallback.", "baixa", 190000, 8, [], ["mod_rate_limit", "mod_audit_logs"], ["int_custom_ext"]),
  sol("api_gateway", "apis_integrations", "Gateway de APIs", "Roteamento centralizado, autenticação, rate limiting e observabilidade.", "alta", 460000, 18, ["mod_rate_limit"], ["mod_abuse_protection", "mod_realtime_monitor"], ["int_cloudflare", "int_aws"]),
  sol("middleware", "apis_integrations", "Middleware", "Camada intermediária de transformação, validação e orquestração.", "media", 280000, 11, [], ["mod_audit_logs", "mod_rate_limit"], ["int_erp_ext"]),
  sol("microservices", "apis_integrations", "Microsserviços", "Serviços independentes desacoplados com mensageria e observabilidade.", "enterprise", 780000, 30, ["mod_rate_limit", "mod_audit_logs"], ["mod_realtime_monitor", "mod_encryption"], ["int_aws", "int_cloudflare"]),
  sol("data_sync", "apis_integrations", "Sincronização de Dados", "Replicação bidirecional/incremental com resolução de conflitos.", "alta", 390000, 16, [], ["mod_audit_logs", "mod_backup"], ["int_supabase"]),
  sol("db_integration", "apis_integrations", "Integração com Bancos de Dados", "Modelagem, migração, views e conectores seguros para bancos relacionais.", "media", 260000, 10, [], ["mod_backup", "mod_encryption"], ["int_supabase"]),
  sol("external_services_int", "apis_integrations", "Integração com Serviços Externos", "Conexão completa com gateways, logística, CRM ou serviços fiscais.", "media", 220000, 9, [], ["mod_audit_logs"], ["int_custom_ext"]),

  // E. Inteligência artificial e automação (15)
  sol("bot_automation", "ai_automation", "Chatbot Inteligente", "Atendimento automatizado contextual para site ou WhatsApp com triagem.", "media", 280000, 11, [], ["mod_internal_chat", "mod_analytics_dash"], ["int_gemini", "int_whatsapp"]),
  sol("virtual_assistant", "ai_automation", "Assistente Virtual", "Assistente conversacional conectado a ferramentas e rotinas do negócio.", "alta", 420000, 16, [], ["mod_auth", "mod_audit_logs"], ["int_gemini", "int_openai"]),
  sol("ai_agent", "ai_automation", "Agente de IA", "Agente autônomo com tool-calling, guardrails, aprovação e trilha de execução.", "enterprise", 640000, 24, ["mod_audit_logs"], ["mod_rbac", "mod_realtime_monitor"], ["int_gemini", "int_openai", "int_supabase"]),
  sol("automated_support", "ai_automation", "Atendimento Automatizado", "Fluxo inteligente 24h integrado a tickets, pedidos e transbordo humano.", "media", 360000, 14, ["mod_notifications"], ["mod_internal_chat", "mod_analytics_dash"], ["int_whatsapp", "int_gemini"]),
  sol("smart_search", "ai_automation", "Busca Inteligente", "Pesquisa semântica e híbrida com entendimento de intenção natural.", "alta", 380000, 15, ["mod_search"], ["mod_filters", "mod_analytics_dash"], ["int_embeddings", "int_supabase"]),
  sol("personalized_recs", "ai_automation", "Recomendações Personalizadas", "Motor de recomendação de produtos/conteúdos baseado em comportamento.", "alta", 440000, 18, [], ["mod_analytics_dash", "mod_kpis"], ["int_embeddings", "int_supabase"]),
  sol("predictive_analytics", "ai_automation", "Análise Preditiva", "Modelos de previsão de demanda, churn, estoque ou receita.", "enterprise", 680000, 26, ["mod_analytics_dash"], ["mod_charts", "mod_custom_reports"], ["int_openai", "int_aws"]),
  sol("auto_classification", "ai_automation", "Classificação Automática", "Categorização automática de tickets, produtos, leads ou textos.", "media", 320000, 12, [], ["mod_audit_logs", "mod_analytics_dash"], ["int_gemini"]),
  sol("info_extraction", "ai_automation", "Extração de Informações", "Extração estruturada (JSON/tabelas) a partir de textos, e-mails ou PDFs.", "media", 340000, 13, [], ["mod_excel_export", "mod_audit_logs"], ["int_gemini", "int_openai"]),
  sol("doc_processing", "ai_automation", "Processamento de Documentos", "Leitura, OCR, validação e indexação automatizada de documentos.", "alta", 480000, 19, ["mod_documents"], ["mod_search", "mod_audit_logs"], ["int_openai", "int_aws"]),
  sol("process_automation", "ai_automation", "Automação de Processos", "Eliminação de tarefas repetitivas integrando APIs, planilhas e sistemas.", "media", 360000, 14, [], ["mod_activity_history", "mod_notifications"], ["int_whatsapp", "int_resend"]),
  sol("llm_integration", "ai_automation", "Integração com Modelos de Linguagem", "Camada de LLMs com prompts versionados, fallback e controle de custo.", "media", 300000, 12, [], ["mod_rate_limit", "mod_audit_logs"], ["int_gemini", "int_openai", "int_anthropic"]),
  sol("ai_database", "ai_automation", "IA Conectada a Banco de Dados", "Consultas seguras em linguagem natural sobre dados reais da empresa.", "alta", 520000, 20, ["mod_rbac"], ["mod_audit_logs", "mod_charts"], ["int_gemini", "int_supabase"]),
  sol("rag_knowledge", "ai_automation", "RAG e Bases de Conhecimento", "Busca vetorial sobre manuais, políticas e PDFs com citações confiáveis.", "alta", 540000, 20, ["mod_search"], ["mod_admin_panel", "mod_rbac"], ["int_embeddings", "int_gemini", "int_supabase"]),
  sol("commercial_ai_automation", "ai_automation", "Automação de Atendimento Comercial", "Qualificação de leads, envio de propostas e follow-up assistido por IA.", "alta", 460000, 18, ["mod_customers"], ["mod_sales", "mod_notifications"], ["int_whatsapp", "int_gemini"]),
];

function mod(
  id: string,
  groupId: ModuleGroupId,
  name: string,
  description: string,
  purpose: string,
  complexity: ComplexityLevel,
  priceCents: number,
  days: number,
  dependsOn?: string[],
): FunctionalModuleItem {
  return { id, groupId, name, description, purpose, complexity, priceCents, days, dependsOn, active: true };
}

export const MODULES_CATALOG: FunctionalModuleItem[] = [
  // Gestão e administração (9)
  mod("mod_admin_panel", "management", "Painel Administrativo", "Área gerencial completa para operação diária.", "Centralizar cadastros, configurações e gestão do sistema.", "media", 110000, 5),
  mod("mod_users", "management", "Gestão de Usuários", "Cadastro, ativação, bloqueio e listagem de contas.", "Controlar quem acessa a plataforma.", "baixa", 55000, 2, ["mod_auth"]),
  mod("mod_permissions", "management", "Gestão de Permissões", "Matriz granular de permissões por recurso e ação.", "Definir exatamente o que cada usuário pode ver ou editar.", "media", 65000, 3, ["mod_users"]),
  mod("mod_rbac", "management", "Controle de Acesso por Função (RBAC)", "Papéis pré-definidos (Dono, Admin, Operador, Financeiro) com isolamento.", "Garantir governança e segurança operacional.", "media", 75000, 3, ["mod_users"]),
  mod("mod_teams", "management", "Gestão de Equipes", "Agrupamento de usuários por setores, metas e responsáveis.", "Organizar operações com múltiplos times.", "baixa", 50000, 2, ["mod_users"]),
  mod("mod_customers", "management", "Gestão de Clientes", "Cadastro completo, histórico de contatos e compras.", "Manter base única e organizada de clientes.", "baixa", 55000, 2),
  mod("mod_suppliers", "management", "Gestão de Fornecedores", "Cadastro de fornecedores, condições e histórico de pedidos.", "Controlar cadeia de suprimentos.", "baixa", 50000, 2),
  mod("mod_products", "management", "Gestão de Produtos", "Catálogo com variações, preços, fotos, SKU e status.", "Gerenciar itens físicos, digitais ou serviços.", "media", 85000, 4),
  mod("mod_categories", "management", "Gestão de Categorias", "Hierarquia de categorias, subcategorias e ordenação.", "Facilitar navegação e organização do catálogo.", "baixa", 35000, 1),

  // Financeiro e comercial (10)
  mod("mod_ap", "finance", "Contas a Pagar", "Lançamento de despesas, vencimentos, recorrência e baixas.", "Evitar atrasos e controlar obrigações financeiras.", "media", 75000, 3),
  mod("mod_ar", "finance", "Contas a Receber", "Parcelas, recebimentos, inadimplência e conciliação.", "Acompanhar previsibilidade de entrada de caixa.", "media", 75000, 3),
  mod("mod_cashflow", "finance", "Fluxo de Caixa", "Visão diária/mensal de entradas, saídas e saldo projetado.", "Dar clareza sobre a saúde financeira.", "media", 85000, 3),
  mod("mod_expenses", "finance", "Controle de Despesas", "Centros de custo, categorias de gasto e comprovantes.", "Identificar onde estão os principais custos.", "baixa", 55000, 2),
  mod("mod_payments", "finance", "Gestão de Pagamentos", "Checkout, status de transação, estornos e reconciliação.", "Processar cobranças com segurança e rastreio.", "alta", 95000, 4),
  mod("mod_billing", "finance", "Faturamento", "Emissão de faturas, cobranças recorrentes e histórico.", "Automatizar ciclos de cobrança B2B ou B2C.", "alta", 90000, 4),
  mod("mod_documents", "finance", "Emissão de Documentos", "Recibos, contratos, pedidos e comprovantes padronizados.", "Formalizar operações comerciais.", "media", 70000, 3),
  mod("mod_sales", "finance", "Gestão de Vendas", "Registro de vendas, descontos, status e metas.", "Acompanhar o funil até o fechamento.", "media", 85000, 4),
  mod("mod_commissions", "finance", "Gestão de Comissões", "Regras percentuais por vendedor/parceiro e extrato de repasse.", "Automatizar remuneração variável sem planilhas.", "media", 80000, 3, ["mod_sales"]),
  mod("mod_finance_reports", "finance", "Relatórios Financeiros", "DRE gerencial, margem, receita por período e comparativos.", "Apoiar decisões financeiras estratégicas.", "media", 80000, 3),

  // Operação (10)
  mod("mod_inventory", "operations", "Controle de Estoque", "Saldo em tempo real, movimentações e alerta de estoque mínimo.", "Evitar rupturas e vendas sem disponibilidade.", "media", 85000, 4),
  mod("mod_orders", "operations", "Gestão de Pedidos", "Fluxo completo do pedido: novo, pago, separação, enviado e concluído.", "Padronizar operação do início à entrega.", "media", 90000, 4),
  mod("mod_deliveries", "operations", "Controle de Entregas", "Rastreio, transportadoras, prazos e confirmação de recebimento.", "Reduzir dúvidas de entrega e melhorar pós-venda.", "media", 75000, 3, ["mod_orders"]),
  mod("mod_scheduling", "operations", "Agendamentos", "Grade de horários, bloqueios, remarcação e confirmação.", "Organizar atendimentos com hora marcada.", "media", 85000, 4),
  mod("mod_bookings", "operations", "Reservas", "Disponibilidade por período, diárias/recursos e regras de cancelamento.", "Controlar ocupação sem overbooking.", "alta", 95000, 4),
  mod("mod_service_orders", "operations", "Ordens de Serviço", "Checklist técnico, status, peças utilizadas e aprovação.", "Rastrear execução de serviços técnicos.", "media", 90000, 4),
  mod("mod_tasks", "operations", "Gestão de Tarefas", "Quadros/listas com responsáveis, prazos e prioridades.", "Manter a equipe alinhada nas entregas.", "baixa", 60000, 3),
  mod("mod_notifications", "operations", "Notificações", "Alertas internos, e-mail ou push para eventos críticos.", "Informar usuários e equipe em tempo hábil.", "baixa", 50000, 2),
  mod("mod_activity_history", "operations", "Histórico de Atividades", "Linha do tempo de ações realizadas em cada registro.", "Dar transparência sobre o que mudou e quando.", "baixa", 45000, 2),
  mod("mod_audit_logs", "operations", "Auditoria de Operações", "Trilha imutável de quem alterou dados sensíveis, IP e timestamp.", "Atender compliance, segurança e rastreabilidade.", "media", 70000, 3),

  // Experiência do usuário (12)
  mod("mod_auth", "ux", "Cadastro e Login", "Autenticação segura com validação, sessão e proteção contra força bruta.", "Permitir acesso individualizado ao sistema.", "baixa", 55000, 2),
  mod("mod_social_login", "ux", "Login Social", "Entrada em 1 clique via Google ou Apple.", "Reduzir fricção no cadastro de novos usuários.", "baixa", 40000, 2, ["mod_auth"]),
  mod("mod_password_recovery", "ux", "Recuperação de Senha", "Fluxo seguro por token temporário enviado por e-mail.", "Permitir autoatendimento sem depender do suporte.", "baixa", 30000, 1, ["mod_auth"]),
  mod("mod_profile", "ux", "Perfil Personalizado", "Edição de dados cadastrais, foto, preferências e endereços.", "Dar autonomia ao usuário sobre sua conta.", "baixa", 40000, 2, ["mod_auth"]),
  mod("mod_exclusive_area", "ux", "Área Exclusiva", "Portal autenticado com conteúdos, pedidos ou recursos restritos.", "Entregar experiência dedicada a clientes/membros.", "media", 75000, 3, ["mod_auth"]),
  mod("mod_favorites", "ux", "Favoritos", "Lista de itens salvos sincronizada para consulta rápida.", "Aumentar retorno e taxa de conversão.", "baixa", 30000, 1),
  mod("mod_reviews", "ux", "Avaliações", "Notas e comentários verificados com moderação administrativa.", "Gerar prova social confiável.", "baixa", 45000, 2),
  mod("mod_comments", "ux", "Comentários", "Discussões encadeadas com moderação e filtro anti-spam.", "Engajar comunidade ou clientes.", "baixa", 45000, 2),
  mod("mod_search", "ux", "Pesquisa Avançada", "Busca rápida com autocompletar, destaque e relevância.", "Ajudar o usuário a encontrar o que precisa em segundos.", "media", 60000, 2),
  mod("mod_filters", "ux", "Filtros Dinâmicos", "Combinação de múltiplos filtros com contagem real e URL compartilhável.", "Facilitar descoberta em catálogos amplos.", "media", 55000, 2),
  mod("mod_internal_chat", "ux", "Chat Interno", "Troca de mensagens entre cliente e equipe ou entre usuários.", "Agilizar atendimento sem sair da plataforma.", "alta", 110000, 5, ["mod_auth"]),
  mod("mod_notif_center", "ux", "Central de Notificações", "Inbox de avisos lidos/não lidos com ações rápidas.", "Centralizar comunicados dentro da interface.", "baixa", 45000, 2, ["mod_notifications"]),

  // Relatórios e inteligência (8)
  mod("mod_analytics_dash", "analytics", "Dashboard Analítico", "Visão consolidada com filtros por período e indicadores-chave.", "Transformar dados operacionais em visão gerencial.", "media", 95000, 4),
  mod("mod_charts", "analytics", "Gráficos Interativos", "Séries temporais, barras, funis e comparativos responsivos.", "Facilitar leitura visual de tendências.", "media", 60000, 2),
  mod("mod_pdf_export", "analytics", "Exportação PDF", "Geração de documentos e relatórios diagramados prontos para impressão.", "Compartilhar relatórios formais com diretoria ou clientes.", "media", 55000, 2),
  mod("mod_excel_export", "analytics", "Exportação Excel / CSV", "Download estruturado de tabelas filtradas para planilhas.", "Permitir análises contábeis e cruzamentos externos.", "baixa", 35000, 1),
  mod("mod_custom_reports", "analytics", "Relatórios Personalizados", "Construtor de filtros, colunas e agrupamentos sob demanda.", "Atender demandas específicas sem novo desenvolvimento.", "alta", 110000, 4),
  mod("mod_kpis", "analytics", "Indicadores de Desempenho (KPIs)", "Metas, variações percentuais e alertas de desvio.", "Monitorar eficiência comercial e operacional.", "media", 65000, 3),
  mod("mod_realtime_monitor", "analytics", "Monitoramento em Tempo Real", "Atualização contínua de filas, eventos e status sem recarregar.", "Dar reação imediata em operações críticas.", "alta", 95000, 4),
  mod("mod_metrics_history", "analytics", "Histórico e Métricas", "Snapshots periódicos para comparação mensal e anual.", "Medir evolução consistente do negócio.", "media", 55000, 2),

  // Segurança (8)
  mod("mod_mfa", "security", "Autenticação Multifator (MFA)", "Segundo fator via app autenticador (TOTP) ou código temporário.", "Proteger contas administrativas contra invasão.", "media", 75000, 3, ["mod_auth"]),
  mod("mod_sessions", "security", "Controle de Sessões", "Listagem de dispositivos conectados e encerramento remoto.", "Dar controle total sobre acessos ativos.", "baixa", 45000, 2, ["mod_auth"]),
  mod("mod_encryption", "security", "Criptografia Avançada", "Criptografia em repouso para campos sensíveis e gestão de chaves.", "Proteger dados críticos e LGPD.", "alta", 90000, 4),
  mod("mod_sec_audit", "security", "Logs de Auditoria de Segurança", "Registro detalhado de logins, falhas e alterações de permissão.", "Investigar incidentes e comprovar governança.", "media", 60000, 2),
  mod("mod_abuse_protection", "security", "Proteção contra Abuso", "Defesa contra bots, brute-force, payloads maliciosos e CSRF.", "Manter a aplicação íntegra e disponível.", "media", 65000, 3),
  mod("mod_rate_limit", "security", "Rate Limiting", "Limitação inteligente de requisições por IP, usuário e rota.", "Evitar sobrecarga e abuso de APIs.", "baixa", 40000, 2),
  mod("mod_backup", "security", "Backup Automatizado", "Rotina agendada de backup com teste de integridade e retenção.", "Garantir recuperação rápida em caso de falha.", "media", 60000, 2),
  mod("mod_adv_rbac", "security", "Controle de Permissões Avançado", "Políticas por tenant/unidade, escopo de registro e aprovação em dois níveis.", "Suportar estruturas corporativas complexas.", "alta", 95000, 4, ["mod_rbac"]),
];

function integ(
  id: string,
  groupId: IntegrationGroupId,
  name: string,
  description: string,
  complexity: ComplexityLevel,
  implementationType: ExternalIntegrationItem["implementationType"],
  devCostCents: number,
  days: number,
  externalRecurringHint: string,
  technicalNotes: string,
  dependencies?: string[],
): ExternalIntegrationItem {
  return {
    id,
    groupId,
    name,
    description,
    complexity,
    implementationType,
    devCostCents,
    days,
    externalRecurringHint,
    dependencies,
    technicalNotes,
    active: true,
  };
}

export const INTEGRATIONS_CATALOG: ExternalIntegrationItem[] = [
  // Pagamentos (6)
  integ("int_stripe", "payments", "Stripe", "Checkout global, cartões, assinaturas recorrentes e webhooks.", "media", "Webhook + SDK", 85000, 4, "Taxa por transação cobrada diretamente pela Stripe", "Implementação com idempotência e verificação de assinatura de webhook."),
  integ("int_mercadopago", "payments", "Mercado Pago", "PIX instantâneo, cartão, boleto e confirmação via webhook oficial.", "media", "Webhook + SDK", 85000, 4, "Taxa por transação cobrada diretamente pelo Mercado Pago", "Validação server-side de pagamento e proteção contra cobrança duplicada."),
  integ("int_pagseguro", "payments", "PagSeguro / PagBank", "Checkout transparente, PIX e parcelamento nacional.", "media", "API REST", 85000, 4, "Taxa por transação cobrada diretamente pelo PagBank", "Requer credenciais de produção e endpoint HTTPS para notificações."),
  integ("int_pagarme", "payments", "Pagar.me", "Gateway brasileiro com split de pagamentos para marketplaces.", "alta", "Webhook + SDK", 110000, 5, "Taxa por transação + plano do gateway", "Indicado para marketplaces e operações com split entre recebedores."),
  integ("int_paypal", "payments", "PayPal", "Pagamentos internacionais em múltiplas moedas.", "media", "Webhook + SDK", 80000, 3, "Taxa por transação cobrada pelo PayPal", "Fluxo de captura server-side com confirmação de IPN/Webhook."),
  integ("int_asaas", "payments", "Asaas", "Cobrança recorrente, PIX, boleto, régua de cobrança e NF.", "media", "Webhook + SDK", 85000, 4, "Tarifa por boleto/PIX/cartão cobrada pelo Asaas", "Excelente para SaaS, assinaturas e faturamento B2B no Brasil."),

  // Comunicação (6)
  integ("int_whatsapp", "communication", "WhatsApp Business API", "Envio de notificações, atendimento e webhooks oficiais da Meta.", "alta", "Webhook + SDK", 110000, 5, "Custo por conversa cobrado pela Meta / BSP", "Exige conta Meta Business verificada e templates aprovados."),
  integ("int_smtp", "communication", "SMTP", "Envio de e-mails transacionais usando servidor SMTP existente.", "baixa", "API REST", 35000, 1, "Custo do provedor de e-mail do cliente", "Configuração de SPF/DKIM/DMARC recomendada para entregabilidade."),
  integ("int_sendgrid", "communication", "SendGrid", "E-mails transacionais em escala com rastreio de entrega.", "baixa", "API REST", 45000, 2, "Plano SendGrid conforme volume mensal de disparos", "Templates dinâmicos e webhooks de bounce/entrega."),
  integ("int_resend", "communication", "Resend", "E-mail transacional moderno com templates React e alta entregabilidade.", "baixa", "API REST", 40000, 2, "Plano gratuito inicial; planos pagos conforme volume", "Domínio verificado via DNS para envios autenticados."),
  integ("int_twilio", "communication", "Twilio", "SMS, verificação OTP por telefone e mensageria programável.", "media", "API REST", 70000, 3, "Cobrança por SMS/minuto pela Twilio", "Suporta fallback e controle de custo por limite diário."),
  integ("int_fcm", "communication", "Firebase Cloud Messaging", "Notificações push para web (PWA), Android e iOS.", "media", "SDK / Cloud", 65000, 3, "Gratuito na camada padrão do Firebase", "Gerenciamento de tokens por dispositivo e tópicos."),

  // Mapas e localização (4)
  integ("int_gmaps", "maps", "Google Maps", "Mapas interativos, marcadores, rotas e cálculo de distância.", "media", "SDK / Cloud", 65000, 3, "Consumo pago por requisição na Google Cloud", "Restrição de chave por domínio e controle de cota."),
  integ("int_gplaces", "maps", "Google Places", "Autocompletar endereços e busca de estabelecimentos.", "baixa", "API REST", 50000, 2, "Cobrança por sessão/consulta na Google Cloud", "Uso de session tokens para reduzir custo de API."),
  integ("int_mapbox", "maps", "Mapbox", "Mapas vetoriais customizáveis e geocodificação de alta performance.", "media", "SDK / Cloud", 65000, 3, "Camada gratuita inicial; cobrança por carregamentos", "Ideal para plataformas imobiliárias e logística."),
  integ("int_geolocation", "maps", "APIs de Geolocalização", "Detecção de CEP, coordenadas e proximidade geográfica.", "baixa", "API REST", 40000, 2, "Gratuito ou plano baixo conforme provedor", "Cache local de consultas para desempenho e resiliência."),

  // Autenticação e infraestrutura (7)
  integ("int_google_oauth", "auth_infra", "Google OAuth", "Login seguro com conta Google (OAuth 2.0 / OIDC).", "baixa", "OAuth 2.0", 40000, 2, "Gratuito", "Configuração de tela de consentimento e URIs de callback.", ["mod_auth"]),
  integ("int_apple_signin", "auth_infra", "Apple Sign-In", "Login oficial Apple (obrigatório em apps iOS com login social).", "media", "OAuth 2.0", 55000, 2, "Conta Apple Developer (anual)", "Requer chaves privadas geradas no portal Apple Developer.", ["mod_auth"]),
  integ("int_supabase", "auth_infra", "Supabase", "Postgres gerenciado, Auth, RLS, Storage e Realtime.", "baixa", "SDK / Cloud", 50000, 2, "Plano gratuito inicial; Pro a partir de US$ 25/mês", "Políticas de Row-Level Security e migrations versionadas."),
  integ("int_firebase", "auth_infra", "Firebase", "Autenticação, Firestore, Analytics e Cloud Messaging.", "media", "SDK / Cloud", 60000, 3, "Spark gratuito / Blaze sob demanda", "Regras de segurança rigorosas para acesso a coleções."),
  integ("int_aws", "auth_infra", "AWS", "Infraestrutura cloud escalável (S3, RDS, EC2, SQS, SES).", "alta", "SDK / Cloud", 120000, 5, "Cobrança sob demanda diretamente na AWS", "Provisionamento com IAM de menor privilégio e monitoramento."),
  integ("int_cloudflare", "auth_infra", "Cloudflare", "CDN global, WAF, DNS, Workers e proteção DDoS.", "baixa", "SDK / Cloud", 45000, 2, "Plano gratuito ou Pro/Workers conforme tráfego", "Cache inteligente, SSL estrito e regras de firewall."),
  integ("int_vercel", "auth_infra", "Vercel", "Hospedagem otimizada para Next.js com deploys automáticos e Edge.", "baixa", "SDK / Cloud", 35000, 1, "Hobby/Pro cobrado diretamente pela Vercel", "CI/CD integrado ao Git com ambientes de preview e produção."),

  // Inteligência artificial (6)
  integ("int_openai", "ai_providers", "OpenAI API", "Modelos GPT para geração de texto, raciocínio e chamadas de função.", "media", "Streaming / RPC", 75000, 3, "Cobrança por tokens consumidos na OpenAI", "Controle de limite de tokens, streaming e fallback."),
  integ("int_gemini", "ai_providers", "Gemini API", "Modelos Google Gemini multimodais (texto, imagem, áudio e documentos).", "media", "Streaming / RPC", 75000, 3, "Cobrança por tokens na Google AI / Vertex", "Suporte a contexto longo e saída estruturada JSON."),
  integ("int_anthropic", "ai_providers", "Anthropic API", "Modelos Claude para análise profunda, redação e agentes.", "media", "Streaming / RPC", 75000, 3, "Cobrança por tokens na Anthropic", "Ideal para análise de documentos extensos e precisão textual."),
  integ("int_embeddings", "ai_providers", "Serviços de Embeddings", "Vetorização semântica para busca inteligente e RAG.", "alta", "API REST", 90000, 4, "Custo baixo por milhão de tokens + banco vetorial", "Pipeline de chunking, indexação pgvector e re-ranking."),
  integ("int_transcription", "ai_providers", "Serviços de Transcrição", "Conversão de áudio e vídeo em texto com timestamps.", "media", "API REST", 65000, 3, "Cobrança por minuto de áudio processado", "Processamento assíncrono com fila para arquivos grandes."),
  integ("int_image_gen", "ai_providers", "Serviços de Geração de Imagens", "Criação e edição automatizada de imagens via IA.", "media", "API REST", 75000, 3, "Cobrança por imagem gerada no provedor", "Armazenamento em bucket e controle de cota por usuário."),

  // Outros serviços (7)
  integ("int_erp_ext", "other_services", "ERPs Externos", "Sincronização de produtos, estoque e pedidos com ERP (Bling, Tiny, Omie, SAP).", "alta", "API REST", 140000, 6, "Plano do ERP contratado pelo cliente", "Mapeamento de SKUs, filas de sincronização e logs de conciliação."),
  integ("int_crm_ext", "other_services", "CRMs Externos", "Envio de leads e atualização de negócios (HubSpot, Pipedrive, RD Station).", "media", "Webhook + SDK", 85000, 4, "Plano do CRM contratado pelo cliente", "Deduplicação de contatos e mapeamento de estágios do funil."),
  integ("int_pay_gateway", "other_services", "Gateways de Pagamento Customizados", "Integração com adquirente ou gateway específico do cliente.", "alta", "API REST", 120000, 5, "Taxas negociadas com o adquirente", "Sujeito à documentação técnica oficial do provedor."),
  integ("int_fiscal", "other_services", "Sistemas Fiscais (NF-e / NFS-e / NFC-e)", "Emissão automática de notas fiscais via API fiscal (Focus, eNotas, TecnoSpeed).", "alta", "Webhook + SDK", 130000, 5, "Mensalidade do provedor fiscal + certificado A1", "Requer certificado digital A1 válido e cadastro fiscal da empresa."),
  integ("int_ecommerce_ext", "other_services", "Plataformas de E-commerce", "Integração com Mercado Livre, Shopee, Shopify ou WooCommerce.", "alta", "OAuth 2.0", 135000, 6, "Comissões/planos da plataforma externa", "Sincronização de catálogo, estoque e pedidos via OAuth + Webhooks."),
  integ("int_digital_sign", "other_services", "Serviços de Assinatura Digital", "Assinatura eletrônica com validade jurídica (Clicksign, DocuSign, ZapSign).", "media", "Webhook + SDK", 80000, 3, "Plano por envelope/assinatura no provedor", "Geração automática de documentos e callback de assinatura concluída."),
  integ("int_custom_ext", "other_services", "Integrações Personalizadas", "Conector exclusivo para API proprietária ou parceiro específico.", "alta", "API REST", 110000, 5, "Conforme contrato com o serviço externo", "Escopo refinado após análise da documentação técnica da API."),
];

export const TECH_OPTIONS: TechOption[] = [
  // Frontend (standard choices = R$ 0 extra; only charge when adding real extra engineering effort)
  { id: "nextjs", label: "Next.js", category: "frontend", devImpactCents: 0, daysImpact: 0, note: "SSR, SEO e alta performance — stack recomendada SMKON." },
  { id: "react", label: "React", category: "frontend", devImpactCents: 0, daysImpact: 0, note: "SPA moderna e flexível." },
  { id: "vue", label: "Vue", category: "frontend", devImpactCents: 0, daysImpact: 0, note: "Framework progressivo leve." },
  { id: "angular", label: "Angular", category: "frontend", devImpactCents: 45000, daysImpact: 2, note: "Arquitetura corporativa robusta com maior boilerplate inicial." },
  { id: "svelte", label: "Svelte", category: "frontend", devImpactCents: 0, daysImpact: 0, note: "Bundle enxuto e alta reatividade." },
  { id: "html_js", label: "HTML / CSS / JavaScript", category: "frontend", devImpactCents: 0, daysImpact: 0, note: "Leve e direto para projetos simples ou APIs." },
  { id: "other_fe", label: "Outra tecnologia Frontend", category: "frontend", devImpactCents: 40000, daysImpact: 2, note: "Requer alinhamento técnico específico." },

  // Backend
  { id: "nodejs", label: "Node.js", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Mesma linguagem do frontend, alta produtividade." },
  { id: "nestjs", label: "NestJS", category: "backend", devImpactCents: 35000, daysImpact: 2, note: "Arquitetura modular corporativa para APIs de grande porte." },
  { id: "express", label: "Express", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Leve e direto para APIs REST." },
  { id: "python", label: "Python", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Ideal para dados, automações e IA." },
  { id: "django", label: "Django", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Produtivo com ORM e admin integrados." },
  { id: "fastapi", label: "FastAPI", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Alta velocidade para APIs Python e microsserviços de IA." },
  { id: "php", label: "PHP", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Ampla compatibilidade com hospedagens tradicionais." },
  { id: "laravel", label: "Laravel", category: "backend", devImpactCents: 0, daysImpact: 0, note: "Ecossistema maduro para sistemas web." },
  { id: "java", label: "Java (Spring)", category: "backend", devImpactCents: 80000, daysImpact: 4, note: "Alto rigor corporativo e setup mais extenso." },
  { id: "dotnet", label: ".NET (C#)", category: "backend", devImpactCents: 80000, daysImpact: 4, note: "Ecossistema enterprise Microsoft." },

  // Banco de dados
  { id: "postgresql", label: "PostgreSQL", category: "database", devImpactCents: 0, daysImpact: 0, note: "Relacional robusto, padrão ouro para integridade." },
  { id: "supabase", label: "Supabase", category: "database", devImpactCents: 0, daysImpact: 0, note: "Postgres + Auth + Storage + RLS gerenciados." },
  { id: "mysql", label: "MySQL", category: "database", devImpactCents: 0, daysImpact: 0, note: "Relacional amplamente adotado." },
  { id: "mongodb", label: "MongoDB", category: "database", devImpactCents: 25000, daysImpact: 1, note: "NoSQL orientado a documentos para esquemas flexíveis." },
  { id: "firebase", label: "Firebase", category: "database", devImpactCents: 25000, daysImpact: 1, note: "Realtime/NoSQL gerenciado pelo Google." },
  { id: "redis", label: "Redis (Cache / Filas)", category: "database", devImpactCents: 45000, daysImpact: 2, note: "Camada adicional de cache e filas de alta velocidade." },

  // Infraestrutura
  { id: "shared_hosting", label: "Hospedagem Compartilhada", category: "infra", devImpactCents: 0, daysImpact: 0, infraMonthlyHint: "R$ 30–80/mês (terceiro)", note: "Econômica para sites simples." },
  { id: "vps", label: "VPS Dedicada", category: "infra", devImpactCents: 45000, daysImpact: 2, infraMonthlyHint: "R$ 60–250/mês (terceiro)", note: "Provisionamento Linux, firewall, proxy reverso e SSL." },
  { id: "cloud", label: "Cloud (AWS / GCP / Azure)", category: "infra", devImpactCents: 65000, daysImpact: 2, infraMonthlyHint: "Sob demanda no provedor", note: "Alta disponibilidade e escalabilidade gerenciada." },
  { id: "serverless", label: "Serverless / Edge", category: "infra", devImpactCents: 30000, daysImpact: 1, infraMonthlyHint: "Conforme requisições", note: "Baixa latência global e escala automática." },
  { id: "containers", label: "Containers (Docker)", category: "infra", devImpactCents: 55000, daysImpact: 2, infraMonthlyHint: "Conforme servidor", note: "Ambientes reproduzíveis e deploy padronizado." },
  { id: "kubernetes", label: "Kubernetes", category: "infra", devImpactCents: 180000, daysImpact: 6, infraMonthlyHint: "Cluster gerenciado", note: "Orquestração avançada para alta escala crítica." },
  { id: "cdn", label: "CDN Global", category: "infra", devImpactCents: 20000, daysImpact: 1, infraMonthlyHint: "Gratuito a R$ 100/mês", note: "Entrega rápida de mídia e proteção de borda." },
  { id: "storage", label: "Armazenamento de Arquivos (Bucket)", category: "infra", devImpactCents: 30000, daysImpact: 1, infraMonthlyHint: "Por GB armazenado", note: "Upload seguro com URLs assinadas." },
  { id: "backup", label: "Backup Automatizado", category: "infra", devImpactCents: 35000, daysImpact: 1, infraMonthlyHint: "Por GB de retenção", note: "Rotina diária com política de restauração." },
  { id: "monitoring", label: "Monitoramento & Observabilidade", category: "infra", devImpactCents: 45000, daysImpact: 2, infraMonthlyHint: "Conforme telemetria", note: "Alertas de erro, uptime e métricas de latência." },
];
