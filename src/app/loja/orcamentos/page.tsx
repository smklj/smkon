"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  calculateEngineeringQuote,
  DEFAULT_QUOTE_ADMIN_CONFIG,
  INTEGRATION_GROUPS,
  INTEGRATIONS_CATALOG,
  MODULE_GROUPS,
  MODULES_CATALOG,
  SOLUTION_CATEGORIES,
  SOLUTIONS_CATALOG,
  TECH_OPTIONS,
  type EngineeringQuoteInput,
  type PermissionDepth,
  type SecurityLevel,
  type SoftwareUrgency,
  type UserScale,
} from "@/lib/store/quote-engine";
import type {
  ExternalIntegrationItem,
  FunctionalModuleItem,
  SolutionCategoryId,
  SolutionItem,
} from "@/lib/store/quote-catalog";
import type { StoredQuoteProposal } from "@/lib/store/quote-repository";
import {
  formatProposalBRL,
  printProposalPdf,
  ProposalPreviewCard,
} from "@/components/store/quotes/ProposalPrintDocument";

const STEPS = [
  { id: 1, title: "Solução", subtitle: "Tipo de projeto" },
  { id: 2, title: "Escopo", subtitle: "Características" },
  { id: 3, title: "Módulos", subtitle: "Funcionalidades" },
  { id: 4, title: "Integrações", subtitle: "APIs e serviços" },
  { id: 5, title: "Técnico", subtitle: "Stack e infra" },
  { id: 6, title: "Prazo", subtitle: "Serviços e SLA" },
  { id: 7, title: "Dados", subtitle: "Contato comercial" },
  { id: 8, title: "Proposta", subtitle: "Resumo e PDF" },
] as const;

const STORAGE_SAVED_KEY = "smkon_quote_saved_configs_v2";
const STORAGE_FAV_MODS_KEY = "smkon_quote_fav_modules_v2";

type SavedConfigEntry = {
  id: string;
  label: string;
  savedAt: string;
  input: EngineeringQuoteInput;
  totalCents: number;
  estimatedDays: number;
  solutionName: string;
};

const DEFAULT_INPUT: EngineeringQuoteInput = {
  solutionId: "ecommerce_store",
  pagesOrScreens: 8,
  expectedUsers: "up_to_5k",
  needsAdminPanel: true,
  permissionLevels: "rbac",
  needsAutomations: false,
  needsAi: false,
  responsiveness: "mobile_first",
  moduleIds: [],
  integrationIds: ["int_mercadopago", "int_resend"],
  frontend: "nextjs",
  backend: "nodejs",
  database: "postgresql",
  infraIds: ["cloud", "cdn", "backup"],
  securityLevel: "enhanced",
  urgency: "standard",
  includeDeploy: true,
  includeMaintenance: false,
  includeSupport: false,
  includeQa: true,
};

export default function OrcamentosPage() {
  const [step, setStep] = useState<number>(1);
  const [draftTimestamp, setDraftTimestamp] = useState<number>(0);
  const [input, setInput] = useState<EngineeringQuoteInput>(DEFAULT_INPUT);

  // Catálogo carregado da API pública (reflete preços e itens ativos do Admin, sem margens internas)
  const [solutions, setSolutions] = useState<SolutionItem[]>(SOLUTIONS_CATALOG);
  const [modules, setModules] = useState<FunctionalModuleItem[]>(MODULES_CATALOG);
  const [integrations, setIntegrations] = useState<ExternalIntegrationItem[]>(INTEGRATIONS_CATALOG);
  const [publicPolicy, setPublicPolicy] = useState({
    validityDays: DEFAULT_QUOTE_ADMIN_CONFIG.proposalValidityDays,
    commercialTerms: DEFAULT_QUOTE_ADMIN_CONFIG.commercialTerms,
    warrantyAndSupportTerms: DEFAULT_QUOTE_ADMIN_CONFIG.warrantyAndSupportTerms,
  });

  // Filtros e buscas do configurador
  const [activeCategory, setActiveCategory] = useState<SolutionCategoryId>("web_platforms");
  const [solutionSearch, setSolutionSearch] = useState("");
  const [activeModuleGroup, setActiveModuleGroup] = useState<string>("all");
  const [moduleSearch, setModuleSearch] = useState("");
  const [onlyFavoriteModules, setOnlyFavoriteModules] = useState(false);
  const [favoriteModules, setFavoriteModules] = useState<string[]>([]);
  const [activeIntegrationGroup, setActiveIntegrationGroup] = useState<string>("all");
  const [integrationSearch, setIntegrationSearch] = useState("");

  // Dados comerciais (Etapa 7)
  const [clientName, setClientName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientWhatsapp, setClientWhatsapp] = useState("");
  const [projectName, setProjectName] = useState("");
  const [description, setDescription] = useState("");
  const [objectives, setObjectives] = useState("");
  const [notes, setNotes] = useState("");

  // Estado de emissão e proposta
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emittedProposal, setEmittedProposal] = useState<StoredQuoteProposal | null>(null);
  const [sharePath, setSharePath] = useState<string | null>(null);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Configurações salvas, comparação e resumo mobile (carregadas em efeito para evitar hydration mismatch)
  const [savedConfigs, setSavedConfigs] = useState<SavedConfigEntry[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [sharedBanner, setSharedBanner] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDraftTimestamp(Date.now());
      try {
        const rawFav = localStorage.getItem(STORAGE_FAV_MODS_KEY);
        if (rawFav) setFavoriteModules(JSON.parse(rawFav) as string[]);
      } catch {
        // Ignora storage indisponível
      }
      try {
        const rawSaved = localStorage.getItem(STORAGE_SAVED_KEY);
        if (rawSaved) setSavedConfigs(JSON.parse(rawSaved) as SavedConfigEntry[]);
      } catch {
        // Ignora storage indisponível
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // Carrega catálogo público + proposta compartilhada (se houver ?proposta=...&token=...)
  useEffect(() => {
    let active = true;
    fetch("/api/store/quotes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (Array.isArray(data.solutions)) setSolutions(data.solutions);
        if (Array.isArray(data.modules)) setModules(data.modules);
        if (Array.isArray(data.integrations)) setIntegrations(data.integrations);
        if (data.publicPolicy) setPublicPolicy(data.publicPolicy);
      })
      .catch(() => {});

    const params = new URLSearchParams(window.location.search);
    const proto = params.get("proposta");
    const token = params.get("token");
    if (proto && token) {
      fetch(`/api/store/quotes?protocol=${encodeURIComponent(proto)}&token=${encodeURIComponent(token)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data?.proposal) return;
          const prop = data.proposal as StoredQuoteProposal;
          setEmittedProposal(prop);
          setInput(prop.input);
          setClientName(prop.client.name);
          setCompanyName(prop.client.company || "");
          setClientEmail(prop.client.email || "");
          setClientWhatsapp(prop.client.phone || "");
          setProjectName(prop.client.projectName || "");
          setDescription(prop.client.description || "");
          setObjectives(prop.client.objectives || "");
          setNotes(prop.client.notes || "");
          setSharedBanner(`Proposta compartilhada ${prop.protocol} carregada.`);
          setStep(8);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, []);

  // Recálculo dinâmico em tempo real (usando preços públicos carregados)
  const liveQuote = useMemo(() => {
    const config = {
      ...DEFAULT_QUOTE_ADMIN_CONFIG,
      solutionPriceOverrides: Object.fromEntries(solutions.map((s) => [s.id, s.baseCents])),
      modulePriceOverrides: Object.fromEntries(modules.map((m) => [m.id, m.priceCents])),
      integrationPriceOverrides: Object.fromEntries(integrations.map((i) => [i.id, i.devCostCents])),
      proposalValidityDays: publicPolicy.validityDays,
      commercialTerms: publicPolicy.commercialTerms,
      warrantyAndSupportTerms: publicPolicy.warrantyAndSupportTerms,
    };
    return calculateEngineeringQuote(input, config);
  }, [input, solutions, modules, integrations, publicPolicy]);

  const currentSolution = useMemo(
    () => solutions.find((s) => s.id === input.solutionId) || solutions[0],
    [solutions, input.solutionId],
  );

  const filteredSolutions = useMemo(() => {
    const q = solutionSearch.trim().toLowerCase();
    return solutions.filter((s) => {
      if (q) {
        return s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
      }
      return s.categoryId === activeCategory;
    });
  }, [solutions, activeCategory, solutionSearch]);

  const filteredModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return modules.filter((m) => {
      if (onlyFavoriteModules && !favoriteModules.includes(m.id)) return false;
      if (activeModuleGroup !== "all" && m.groupId !== activeModuleGroup) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.purpose.toLowerCase().includes(q)
      );
    });
  }, [modules, activeModuleGroup, moduleSearch, onlyFavoriteModules, favoriteModules]);

  const filteredIntegrations = useMemo(() => {
    const q = integrationSearch.trim().toLowerCase();
    return integrations.filter((i) => {
      if (activeIntegrationGroup !== "all" && i.groupId !== activeIntegrationGroup) return false;
      if (!q) return true;
      return i.name.toLowerCase().includes(q) || i.description.toLowerCase().includes(q);
    });
  }, [integrations, activeIntegrationGroup, integrationSearch]);

  const toggleModule = (id: string) => {
    setInput((prev) => ({
      ...prev,
      moduleIds: prev.moduleIds.includes(id)
        ? prev.moduleIds.filter((x) => x !== id)
        : [...prev.moduleIds, id],
    }));
  };

  const toggleIntegration = (id: string) => {
    setInput((prev) => ({
      ...prev,
      integrationIds: prev.integrationIds.includes(id)
        ? prev.integrationIds.filter((x) => x !== id)
        : [...prev.integrationIds, id],
    }));
  };

  const toggleInfra = (id: string) => {
    setInput((prev) => ({
      ...prev,
      infraIds: prev.infraIds.includes(id)
        ? prev.infraIds.filter((x) => x !== id)
        : [...prev.infraIds, id],
    }));
  };

  const toggleFavoriteModule = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavoriteModules((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(STORAGE_FAV_MODS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const applyRecommendation = (targetType: "module" | "integration" | "tech", targetId: string) => {
    if (targetType === "module" && !input.moduleIds.includes(targetId)) {
      toggleModule(targetId);
    } else if (targetType === "integration" && !input.integrationIds.includes(targetId)) {
      toggleIntegration(targetId);
    }
  };

  const saveCurrentConfig = (customLabel?: string) => {
    const entry: SavedConfigEntry = {
      id: `cfg-${Date.now()}`,
      label: customLabel || projectName || `${liveQuote.solutionName} (${savedConfigs.length + 1})`,
      savedAt: new Date().toISOString(),
      input,
      totalCents: liveQuote.totalInvestmentCents,
      estimatedDays: liveQuote.estimatedDays,
      solutionName: liveQuote.solutionName,
    };
    const next = [entry, ...savedConfigs].slice(0, 12);
    setSavedConfigs(next);
    try {
      localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(next));
    } catch {}
  };

  const loadSavedConfig = (entry: SavedConfigEntry) => {
    setInput(entry.input);
    setProjectName(entry.label);
    setEmittedProposal(null);
  };

  const duplicateSavedConfig = (entry: SavedConfigEntry) => {
    saveCurrentConfig(`${entry.label} (Cópia)`);
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-2),
    );
  };

  const handleEmitProposal = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    if (!clientName.trim() || (!clientWhatsapp.trim() && !clientEmail.trim())) {
      setErrorMsg("Informe seu nome e WhatsApp ou e-mail na Etapa 7 para emitir a proposta.");
      setStep(7);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/store/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...input,
          clientName,
          companyName,
          clientEmail,
          clientWhatsapp,
          projectName,
          description,
          objectives,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Não foi possível gerar a proposta.");
      } else {
        setEmittedProposal(data.proposal);
        setSharePath(data.sharePath || null);
        setWhatsappUrl(data.whatsappUrl || null);
        setStep(8);
      }
    } catch {
      setErrorMsg("Erro de conexão ao emitir proposta. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!sharePath) return;
    const fullUrl = `${window.location.origin}${sharePath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {}
  };

  const comparedEntries = savedConfigs.filter((c) => compareIds.includes(c.id));

  return (
    <div className="orc-page">
      <header className="orc-hero">
        <div>
          <span className="orc-kicker">SMKON ENGINEERING · CONFIGURADOR INTELIGENTE</span>
          <h1 className="orc-h1">Simulador de Sites, Sistemas, Apps e APIs</h1>
          <p className="orc-subtitle">
            Dimensione escopo, módulos, integrações, stack técnica e cronograma com transparência
            comercial e geração imediata de proposta em PDF.
          </p>
        </div>
        <div className="orc-hero-actions">
          <button type="button" className="store-btn store-btn-secondary" onClick={() => saveCurrentConfig()}>
            Salvar rascunho
          </button>
          {emittedProposal && (
            <button
              type="button"
              className="store-btn store-btn-primary"
              onClick={() => printProposalPdf(emittedProposal)}
            >
              Exportar PDF
            </button>
          )}
        </div>
      </header>

      {sharedBanner && (
        <div className="orc-alert orc-alert-info" role="status">
          <strong>{sharedBanner}</strong> Você pode revisar o escopo, exportar o PDF ou ajustar itens para gerar uma nova versão.
        </div>
      )}

      {/* Barra de progresso das 8 etapas */}
      <nav className="orc-stepper" aria-label="Etapas do configurador">
        {STEPS.map((s) => {
          const isActive = step === s.id;
          const isDone = step > s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`orc-step-btn ${isActive ? "is-active" : ""} ${isDone ? "is-done" : ""}`}
              aria-current={isActive ? "step" : undefined}
            >
              <span className="orc-step-num">{s.id}</span>
              <span className="orc-step-text">
                <strong>{s.title}</strong>
                <small>{s.subtitle}</small>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="orc-layout">
        {/* Área principal */}
        <main className="orc-main">
          {/* ETAPA 1 — TIPO DE SOLUÇÃO */}
          {step === 1 && (
            <section className="orc-card">
              <div className="orc-section-head">
                <div>
                  <h2>1. Escolha o tipo de solução</h2>
                  <p className="orc-muted">
                    89 soluções organizadas em 5 categorias — de landing pages a ERPs, SaaS, APIs e agentes de IA.
                  </p>
                </div>
                <input
                  type="search"
                  className="orc-input orc-search"
                  placeholder="Buscar solução (ex: ERP, SaaS, Marketplace, Chatbot)..."
                  value={solutionSearch}
                  onChange={(e) => setSolutionSearch(e.target.value)}
                  aria-label="Buscar tipo de solução"
                />
              </div>

              {!solutionSearch.trim() && (
                <div className="orc-tabs" role="tablist">
                  {SOLUTION_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={activeCategory === cat.id}
                      className={`orc-tab ${activeCategory === cat.id ? "is-active" : ""}`}
                      onClick={() => setActiveCategory(cat.id)}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
              )}

              <div className="orc-grid-cards">
                {filteredSolutions.map((sol) => {
                  const selected = input.solutionId === sol.id;
                  return (
                    <button
                      key={sol.id}
                      type="button"
                      className={`orc-option-card ${selected ? "is-selected" : ""}`}
                      onClick={() =>
                        setInput((prev) => ({
                          ...prev,
                          solutionId: sol.id,
                          needsAi: sol.categoryId === "ai_automation" ? true : prev.needsAi,
                        }))
                      }
                    >
                      <div className="orc-option-top">
                        <strong>{sol.name}</strong>
                        <span className={`orc-badge orc-badge-${sol.complexity}`}>{sol.complexity}</span>
                      </div>
                      <p className="orc-muted">{sol.description}</p>
                      <div className="orc-option-foot">
                        <span>Base: {formatProposalBRL(sol.baseCents)}</span>
                        <span>~{sol.baseDays}d úteis</span>
                      </div>
                    </button>
                  );
                })}
                {filteredSolutions.length === 0 && (
                  <p className="orc-muted">Nenhuma solução encontrada para &ldquo;{solutionSearch}&rdquo;.</p>
                )}
              </div>
            </section>
          )}

          {/* ETAPA 2 — CARACTERÍSTICAS DO PROJETO */}
          {step === 2 && (
            <section className="orc-card">
              <h2>2. Características e dimensionamento do projeto</h2>
              <p className="orc-muted">
                Solução selecionada: <strong>{currentSolution?.name}</strong>. Ajuste o volume de telas, usuários e requisitos funcionais.
              </p>

              <div className="orc-form-grid">
                <div className="orc-field">
                  <label htmlFor="orc-pages">
                    Quantidade estimada de páginas, telas ou endpoints: <strong>{input.pagesOrScreens}</strong>
                  </label>
                  <input
                    id="orc-pages"
                    type="range"
                    min={1}
                    max={60}
                    value={input.pagesOrScreens}
                    onChange={(e) => setInput((p) => ({ ...p, pagesOrScreens: Number(e.target.value) }))}
                  />
                  <span className="orc-muted">Até 5 telas/endpoints incluídos na base; extras dimensionados proporcionalmente.</span>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-users">Volume esperado de usuários simultâneos / cadastrados</label>
                  <select
                    id="orc-users"
                    className="orc-input"
                    value={input.expectedUsers}
                    onChange={(e) => setInput((p) => ({ ...p, expectedUsers: e.target.value as UserScale }))}
                  >
                    <option value="up_to_500">Até 500 usuários (operação inicial)</option>
                    <option value="up_to_5k">Até 5.000 usuários (crescimento)</option>
                    <option value="up_to_50k">Até 50.000 usuários (alta demanda)</option>
                    <option value="enterprise">Acima de 50.000 / Enterprise</option>
                  </select>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-perms">Níveis de permissão e acesso</label>
                  <select
                    id="orc-perms"
                    className="orc-input"
                    value={input.permissionLevels}
                    onChange={(e) => setInput((p) => ({ ...p, permissionLevels: e.target.value as PermissionDepth }))}
                  >
                    <option value="none">Público / sem login</option>
                    <option value="basic">Básico (usuário + admin)</option>
                    <option value="rbac">RBAC (papéis e permissões granulares)</option>
                    <option value="multi_tenant">Multiempresa / Multi-tenant isolado</option>
                  </select>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-resp">Responsividade</label>
                  <select
                    id="orc-resp"
                    className="orc-input"
                    value={input.responsiveness}
                    onChange={(e) =>
                      setInput((p) => ({
                        ...p,
                        responsiveness: e.target.value as EngineeringQuoteInput["responsiveness"],
                      }))
                    }
                  >
                    <option value="mobile_first">Mobile-first (iOS/Android + Desktop)</option>
                    <option value="responsive">Responsivo padrão (Desktop + Mobile)</option>
                    <option value="desktop_only">Foco em Desktop / Estação interna</option>
                  </select>
                </div>
              </div>

              <div className="orc-toggles">
                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.needsAdminPanel}
                    onChange={(e) => setInput((p) => ({ ...p, needsAdminPanel: e.target.checked }))}
                  />
                  <span>
                    <strong>Painel Administrativo</strong>
                    <small>Gestão centralizada de cadastros, conteúdos e operações.</small>
                  </span>
                </label>

                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.needsAutomations}
                    onChange={(e) => setInput((p) => ({ ...p, needsAutomations: e.target.checked }))}
                  />
                  <span>
                    <strong>Automações de Processos</strong>
                    <small>Rotinas agendadas, disparos automáticos e workflows.</small>
                  </span>
                </label>

                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.needsAi}
                    onChange={(e) => setInput((p) => ({ ...p, needsAi: e.target.checked }))}
                  />
                  <span>
                    <strong>Recursos de Inteligência Artificial</strong>
                    <small>LLMs, busca semântica, classificação ou atendimento assistido.</small>
                  </span>
                </label>
              </div>
            </section>
          )}

          {/* ETAPA 3 — MÓDULOS FUNCIONAIS */}
          {step === 3 && (
            <section className="orc-card">
              <div className="orc-section-head">
                <div>
                  <h2>3. Biblioteca de módulos funcionais</h2>
                  <p className="orc-muted">
                    Módulos já incluídos na solução selecionada não são cobrados em duplicidade.
                  </p>
                </div>
                <div className="orc-inline-controls">
                  <input
                    type="search"
                    className="orc-input orc-search"
                    placeholder="Filtrar módulos..."
                    value={moduleSearch}
                    onChange={(e) => setModuleSearch(e.target.value)}
                    aria-label="Filtrar módulos funcionais"
                  />
                  <button
                    type="button"
                    className={`orc-pill ${onlyFavoriteModules ? "is-active" : ""}`}
                    onClick={() => setOnlyFavoriteModules((v) => !v)}
                  >
                    ★ Favoritos ({favoriteModules.length})
                  </button>
                </div>
              </div>

              {liveQuote.recommendations.filter((r) => r.targetType === "module").length > 0 && (
                <div className="orc-recs-box">
                  <strong>Recomendações inteligentes para {liveQuote.solutionName}</strong>
                  <div className="orc-recs-list">
                    {liveQuote.recommendations
                      .filter((r) => r.targetType === "module")
                      .map((rec) => (
                        <div key={rec.id} className="orc-rec-item">
                          <div>
                            <strong>{rec.title}</strong>
                            <p className="orc-muted">{rec.reason}</p>
                          </div>
                          <button
                            type="button"
                            className="store-btn store-btn-secondary"
                            onClick={() => applyRecommendation(rec.targetType, rec.targetId)}
                          >
                            + Adicionar
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div className="orc-tabs">
                <button
                  type="button"
                  className={`orc-tab ${activeModuleGroup === "all" ? "is-active" : ""}`}
                  onClick={() => setActiveModuleGroup("all")}
                >
                  Todos ({modules.length})
                </button>
                {MODULE_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`orc-tab ${activeModuleGroup === g.id ? "is-active" : ""}`}
                    onClick={() => setActiveModuleGroup(g.id)}
                  >
                    {g.name}
                  </button>
                ))}
              </div>

              <div className="orc-grid-cards">
                {filteredModules.map((mod) => {
                  const isIncluded = currentSolution?.includedModules.includes(mod.id);
                  const isSelected = input.moduleIds.includes(mod.id);
                  const isFav = favoriteModules.includes(mod.id);
                  return (
                    <div
                      key={mod.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => !isIncluded && toggleModule(mod.id)}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === " ") && !isIncluded) {
                          e.preventDefault();
                          toggleModule(mod.id);
                        }
                      }}
                      className={`orc-option-card ${isSelected || isIncluded ? "is-selected" : ""} ${isIncluded ? "is-included" : ""}`}
                    >
                      <div className="orc-option-top">
                        <strong>{mod.name}</strong>
                        <div className="orc-option-badges">
                          <span className={`orc-badge orc-badge-${mod.complexity}`}>{mod.complexity}</span>
                          <button
                            type="button"
                            className={`orc-fav-btn ${isFav ? "is-fav" : ""}`}
                            aria-label={isFav ? `Remover ${mod.name} dos favoritos` : `Favoritar ${mod.name}`}
                            onClick={(e) => toggleFavoriteModule(mod.id, e)}
                          >
                            {isFav ? "★" : "☆"}
                          </button>
                        </div>
                      </div>
                      <p className="orc-muted">{mod.description}</p>
                      <div className="orc-option-foot">
                        {isIncluded ? (
                          <span className="orc-included-tag">Já incluído na solução</span>
                        ) : (
                          <span>+{formatProposalBRL(mod.priceCents)}</span>
                        )}
                        <span>{isIncluded ? "Incluso" : isSelected ? "Selecionado" : `+${mod.days}d`}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* ETAPA 4 — INTEGRAÇÕES E SERVIÇOS EXTERNOS */}
          {step === 4 && (
            <section className="orc-card">
              <div className="orc-section-head">
                <div>
                  <h2>4. Integrações e serviços externos</h2>
                  <p className="orc-muted">
                    Separamos claramente o custo de desenvolvimento da integração das taxas/mensalidades pagas diretamente ao provedor.
                  </p>
                </div>
                <input
                  type="search"
                  className="orc-input orc-search"
                  placeholder="Buscar integração (Stripe, WhatsApp, OpenAI)..."
                  value={integrationSearch}
                  onChange={(e) => setIntegrationSearch(e.target.value)}
                  aria-label="Buscar integração"
                />
              </div>

              {liveQuote.recommendations.filter((r) => r.targetType === "integration").length > 0 && (
                <div className="orc-recs-box">
                  <strong>Integrações recomendadas</strong>
                  <div className="orc-recs-list">
                    {liveQuote.recommendations
                      .filter((r) => r.targetType === "integration")
                      .map((rec) => (
                        <div key={rec.id} className="orc-rec-item">
                          <div>
                            <strong>{rec.title}</strong>
                            <p className="orc-muted">{rec.reason}</p>
                          </div>
                          <button
                            type="button"
                            className="store-btn store-btn-secondary"
                            onClick={() => applyRecommendation(rec.targetType, rec.targetId)}
                          >
                            + Adicionar
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div className="orc-tabs">
                <button
                  type="button"
                  className={`orc-tab ${activeIntegrationGroup === "all" ? "is-active" : ""}`}
                  onClick={() => setActiveIntegrationGroup("all")}
                >
                  Todas ({integrations.length})
                </button>
                {INTEGRATION_GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`orc-tab ${activeIntegrationGroup === g.id ? "is-active" : ""}`}
                    onClick={() => setActiveIntegrationGroup(g.id)}
                  >
                    {g.name}
                  </button>
                ))}
              </div>

              <div className="orc-grid-cards">
                {filteredIntegrations.map((integ) => {
                  const selected = input.integrationIds.includes(integ.id);
                  return (
                    <button
                      key={integ.id}
                      type="button"
                      className={`orc-option-card ${selected ? "is-selected" : ""}`}
                      onClick={() => toggleIntegration(integ.id)}
                    >
                      <div className="orc-option-top">
                        <strong>{integ.name}</strong>
                        <span className={`orc-badge orc-badge-${integ.complexity}`}>{integ.complexity}</span>
                      </div>
                      <p className="orc-muted">{integ.description}</p>
                      <div className="orc-integ-meta">
                        <span>Dev: <strong>+{formatProposalBRL(integ.devCostCents)}</strong></span>
                        <span className="orc-muted">Terceiros: {integ.externalRecurringHint}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* ETAPA 5 — REQUISITOS TÉCNICOS */}
          {step === 5 && (
            <section className="orc-card">
              <h2>5. Configuração técnica, infraestrutura e segurança</h2>
              <p className="orc-muted">
                A escolha da stack influencia o orçamento apenas quando há impacto real de engenharia ou infraestrutura.
              </p>

              <div className="orc-form-grid">
                <div className="orc-field">
                  <label htmlFor="orc-fe">Frontend</label>
                  <select
                    id="orc-fe"
                    className="orc-input"
                    value={input.frontend}
                    onChange={(e) => setInput((p) => ({ ...p, frontend: e.target.value }))}
                  >
                    {TECH_OPTIONS.filter((t) => t.category === "frontend").map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} {t.devImpactCents > 0 ? `(+${formatProposalBRL(t.devImpactCents)})` : "(sem adicional)"}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-be">Backend</label>
                  <select
                    id="orc-be"
                    className="orc-input"
                    value={input.backend}
                    onChange={(e) => setInput((p) => ({ ...p, backend: e.target.value }))}
                  >
                    {TECH_OPTIONS.filter((t) => t.category === "backend").map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} {t.devImpactCents > 0 ? `(+${formatProposalBRL(t.devImpactCents)})` : "(sem adicional)"}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-db">Banco de dados</label>
                  <select
                    id="orc-db"
                    className="orc-input"
                    value={input.database}
                    onChange={(e) => setInput((p) => ({ ...p, database: e.target.value }))}
                  >
                    {TECH_OPTIONS.filter((t) => t.category === "database").map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} {t.devImpactCents > 0 ? `(+${formatProposalBRL(t.devImpactCents)})` : "(sem adicional)"}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-sec">Nível de segurança</label>
                  <select
                    id="orc-sec"
                    className="orc-input"
                    value={input.securityLevel}
                    onChange={(e) => setInput((p) => ({ ...p, securityLevel: e.target.value as SecurityLevel }))}
                  >
                    <option value="standard">Padrão (HTTPS, validação, proteção OWASP básica)</option>
                    <option value="enhanced">Reforçada (CSP, rate limiting, auditoria e headers avançados)</option>
                    <option value="enterprise">Enterprise (hardening completo, criptografia e compliance)</option>
                  </select>
                </div>
              </div>

              <h3 className="orc-subhead">Infraestrutura e operação</h3>
              <div className="orc-pill-grid">
                {TECH_OPTIONS.filter((t) => t.category === "infra").map((inf) => {
                  const selected = input.infraIds.includes(inf.id);
                  return (
                    <button
                      key={inf.id}
                      type="button"
                      className={`orc-pill ${selected ? "is-active" : ""}`}
                      onClick={() => toggleInfra(inf.id)}
                    >
                      {inf.label}
                      {inf.devImpactCents > 0 ? ` · +${formatProposalBRL(inf.devImpactCents)}` : ""}
                    </button>
                  );
                })}
              </div>

              {liveQuote.alerts.length > 0 && (
                <div className="orc-alerts-stack">
                  {liveQuote.alerts.map((al, idx) => (
                    <div key={idx} className={`orc-alert orc-alert-${al.severity}`}>
                      <strong>{al.title}:</strong> {al.message}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ETAPA 6 — PRAZO E SERVIÇOS */}
          {step === 6 && (
            <section className="orc-card">
              <h2>6. Prazo, implantação, qualidade e suporte</h2>
              <div className="orc-field">
                <label htmlFor="orc-urgency">Prioridade e velocidade de entrega</label>
                <select
                  id="orc-urgency"
                  className="orc-input"
                  value={input.urgency}
                  onChange={(e) => setInput((p) => ({ ...p, urgency: e.target.value as SoftwareUrgency }))}
                >
                  <option value="standard">Prazo Padrão (melhor custo-benefício)</option>
                  <option value="priority">Prioritário (-20% no prazo, +15% alocação)</option>
                  <option value="express">Expresso (-35% no prazo, +35% squad dedicado)</option>
                </select>
              </div>

              <div className="orc-toggles" style={{ marginTop: 16 }}>
                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.includeDeploy}
                    onChange={(e) => setInput((p) => ({ ...p, includeDeploy: e.target.checked }))}
                  />
                  <span>
                    <strong>Implantação em Produção (Deploy + Domínio + SSL)</strong>
                    <small>Publicação completa no ambiente contratado e checklist de go-live.</small>
                  </span>
                </label>

                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.includeQa}
                    onChange={(e) => setInput((p) => ({ ...p, includeQa: e.target.checked }))}
                  />
                  <span>
                    <strong>Testes Automatizados e Homologação (QA)</strong>
                    <small>Validação de fluxos críticos, responsividade e performance antes do lançamento.</small>
                  </span>
                </label>

                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.includeMaintenance}
                    onChange={(e) => setInput((p) => ({ ...p, includeMaintenance: e.target.checked }))}
                  />
                  <span>
                    <strong>Manutenção Evolutiva Mensal (Opcional)</strong>
                    <small>Atualizações de segurança, monitoramento e pequenas evoluções mensais.</small>
                  </span>
                </label>

                <label className="orc-check-card">
                  <input
                    type="checkbox"
                    checked={input.includeSupport}
                    onChange={(e) => setInput((p) => ({ ...p, includeSupport: e.target.checked }))}
                  />
                  <span>
                    <strong>Suporte Técnico Dedicado Mensal (Opcional)</strong>
                    <small>Atendimento prioritário via canal direto com SLA acordado.</small>
                  </span>
                </label>
              </div>
            </section>
          )}

          {/* ETAPA 7 — DADOS COMERCIAIS */}
          {step === 7 && (
            <section className="orc-card">
              <h2>7. Dados comerciais e briefing do projeto</h2>
              <p className="orc-muted">
                Essas informações constarão na sua proposta comercial oficial em PDF e no protocolo de atendimento.
              </p>

              <form onSubmit={handleEmitProposal} className="orc-form-grid">
                <div className="orc-field">
                  <label htmlFor="orc-name">Seu nome *</label>
                  <input
                    id="orc-name"
                    className="orc-input"
                    required
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Nome completo"
                  />
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-company">Empresa / Marca</label>
                  <input
                    id="orc-company"
                    className="orc-input"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Nome da empresa (opcional)"
                  />
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-email">E-mail *</label>
                  <input
                    id="orc-email"
                    type="email"
                    className="orc-input"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    placeholder="contato@empresa.com.br"
                  />
                </div>

                <div className="orc-field">
                  <label htmlFor="orc-phone">WhatsApp / Telefone *</label>
                  <input
                    id="orc-phone"
                    type="tel"
                    className="orc-input"
                    value={clientWhatsapp}
                    onChange={(e) => setClientWhatsapp(e.target.value)}
                    placeholder="(11) 99999-9999"
                  />
                </div>

                <div className="orc-field orc-field-full">
                  <label htmlFor="orc-proj">Nome do projeto</label>
                  <input
                    id="orc-proj"
                    className="orc-input"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder={`Ex: ${liveQuote.solutionName} da ${companyName || "Minha Empresa"}`}
                  />
                </div>

                <div className="orc-field orc-field-full">
                  <label htmlFor="orc-obj">Objetivos principais</label>
                  <textarea
                    id="orc-obj"
                    rows={2}
                    className="orc-input"
                    value={objectives}
                    onChange={(e) => setObjectives(e.target.value)}
                    placeholder="O que este projeto precisa resolver ou gerar de resultado?"
                  />
                </div>

                <div className="orc-field orc-field-full">
                  <label htmlFor="orc-desc">Descrição e regras de negócio</label>
                  <textarea
                    id="orc-desc"
                    rows={3}
                    className="orc-input"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Conte detalhes do fluxo, referências ou integrações específicas..."
                  />
                </div>

                <div className="orc-field orc-field-full">
                  <label htmlFor="orc-notes">Observações adicionais</label>
                  <textarea
                    id="orc-notes"
                    rows={2}
                    className="orc-input"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Restrições de prazo, orçamento-alvo ou dúvidas técnicas..."
                  />
                </div>

                {errorMsg && (
                  <div className="orc-alert orc-alert-warning orc-field-full" role="alert">
                    {errorMsg}
                  </div>
                )}

                <div className="orc-field-full">
                  <button type="submit" className="store-btn store-btn-primary" disabled={submitting}>
                    {submitting ? "Gerando proposta oficial..." : "Gerar Proposta Comercial Oficial"}
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* ETAPA 8 — RESULTADO E PROPOSTA COMERCIAL */}
          {step === 8 && (
            <section className="orc-card">
              <div className="orc-section-head">
                <div>
                  <h2>8. Proposta Comercial e Detalhamento</h2>
                  <p className="orc-muted">
                    Revise todos os 10 pilares de investimento, etapas de entrega e emita o PDF oficial.
                  </p>
                </div>
                <div className="orc-inline-controls">
                  {emittedProposal ? (
                    <>
                      <button
                        type="button"
                        className="store-btn store-btn-primary"
                        onClick={() => printProposalPdf(emittedProposal)}
                      >
                        Exportar PDF / Imprimir
                      </button>
                      {sharePath && (
                        <button
                          type="button"
                          className="store-btn store-btn-secondary"
                          onClick={handleCopyShareLink}
                        >
                          {copiedLink ? "Link copiado!" : "Compartilhar link"}
                        </button>
                      )}
                      {whatsappUrl && (
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="store-btn store-btn-secondary"
                        >
                          Enviar no WhatsApp
                        </a>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="store-btn store-btn-primary"
                      onClick={() => handleEmitProposal()}
                      disabled={submitting}
                    >
                      {submitting ? "Emitindo..." : "Emitir Protocolo & Liberar PDF"}
                    </button>
                  )}
                </div>
              </div>

              {errorMsg && (
                <div className="orc-alert orc-alert-warning" role="alert">
                  {errorMsg}
                </div>
              )}

              <ProposalPreviewCard
                proposal={
                  emittedProposal || {
                    protocol: "RASCUNHO-PREVIEW",
                    shareToken: "",
                    createdAt: new Date(draftTimestamp).toISOString(),
                    validUntil: new Date(
                      draftTimestamp + liveQuote.validityDays * 24 * 60 * 60 * 1000,
                    ).toISOString(),
                    status: "emitted" as const,
                    client: {
                      name: clientName || "Cliente (preencha na Etapa 7)",
                      company: companyName,
                      email: clientEmail,
                      phone: clientWhatsapp,
                      projectName: projectName || liveQuote.solutionName,
                      description,
                      objectives,
                      notes,
                    },
                    input,
                    result: liveQuote,
                  }
                }
              />
            </section>
          )}

          {/* Navegação Inferior entre Etapas */}
          <div className="orc-nav-footer">
            <button
              type="button"
              className="store-btn store-btn-secondary"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1))}
            >
              ← Etapa anterior
            </button>
            <span className="orc-muted">
              Etapa {step} de {STEPS.length}
            </span>
            {step < 8 ? (
              <button
                type="button"
                className="store-btn store-btn-primary"
                onClick={() => setStep((s) => Math.min(8, s + 1))}
              >
                Próxima etapa →
              </button>
            ) : (
              <button
                type="button"
                className="store-btn store-btn-secondary"
                onClick={() => setStep(1)}
              >
                Revisar do início
              </button>
            )}
          </div>

          {/* Rascunhos salvos e comparação de versões */}
          {savedConfigs.length > 0 && (
            <section className="orc-card" style={{ marginTop: 18 }}>
              <h3>Rascunhos salvos & Comparação de versões</h3>
              <div className="orc-saved-list">
                {savedConfigs.map((cfg) => (
                  <div key={cfg.id} className="orc-saved-row">
                    <div>
                      <strong>{cfg.label}</strong>
                      <div className="orc-muted">
                        {cfg.solutionName} · {formatProposalBRL(cfg.totalCents)} · {cfg.estimatedDays}d úteis
                      </div>
                    </div>
                    <div className="orc-inline-controls">
                      <button type="button" className="orc-pill" onClick={() => loadSavedConfig(cfg)}>
                        Carregar
                      </button>
                      <button type="button" className="orc-pill" onClick={() => duplicateSavedConfig(cfg)}>
                        Duplicar
                      </button>
                      <button
                        type="button"
                        className={`orc-pill ${compareIds.includes(cfg.id) ? "is-active" : ""}`}
                        onClick={() => toggleCompare(cfg.id)}
                      >
                        {compareIds.includes(cfg.id) ? "Comparando" : "Comparar"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {comparedEntries.length === 2 && (
                <div className="orc-compare-box">
                  <h4>Comparação lado a lado</h4>
                  <div className="orc-compare-grid">
                    {comparedEntries.map((c) => (
                      <div key={c.id} className="orc-stage-card">
                        <strong>{c.label}</strong>
                        <p className="orc-muted">{c.solutionName}</p>
                        <div>Investimento: <strong>{formatProposalBRL(c.totalCents)}</strong></div>
                        <div>Prazo: <strong>{c.estimatedDays} dias úteis</strong></div>
                        <div>Módulos: {c.input.moduleIds.length} · Integrações: {c.input.integrationIds.length}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </main>

        {/* Painel lateral fixo (Desktop) */}
        <aside className="orc-sidebar" aria-label="Resumo do orçamento">
          <div className="orc-summary-card">
            <span className="orc-kicker">RESUMO EM TEMPO REAL</span>
            <h3 className="orc-summary-title">{liveQuote.solutionName}</h3>
            <p className="orc-muted">{liveQuote.categoryName}</p>

            <div className="orc-summary-price">
              <span className="orc-muted">Investimento estimado</span>
              <strong>{formatProposalBRL(liveQuote.totalInvestmentCents)}</strong>
              <small className="orc-muted">
                Faixa: {formatProposalBRL(liveQuote.minEstimateCents)} – {formatProposalBRL(liveQuote.maxEstimateCents)}
              </small>
            </div>

            <div className="orc-summary-meta">
              <div>
                <span className="orc-muted">Prazo</span>
                <strong>{liveQuote.estimatedDays} dias úteis</strong>
              </div>
              <div>
                <span className="orc-muted">Módulos extras</span>
                <strong>{liveQuote.billedModules.length}</strong>
              </div>
              <div>
                <span className="orc-muted">Integrações</span>
                <strong>{liveQuote.integrations.length}</strong>
              </div>
            </div>

            {liveQuote.monthlyRecurringCents > 0 && (
              <div className="orc-summary-rec">
                Recorrência opcional: <strong>{formatProposalBRL(liveQuote.monthlyRecurringCents)}/mês</strong>
              </div>
            )}

            <div className="orc-summary-pillars">
              {liveQuote.breakdown
                .filter((b) => !b.recurring && b.amountCents > 0)
                .map((b) => (
                  <div key={b.id} className="orc-summary-line">
                    <span>{b.label}</span>
                    <span>{formatProposalBRL(b.amountCents)}</span>
                  </div>
                ))}
            </div>

            <button
              type="button"
              className="store-btn store-btn-primary"
              style={{ width: "100%", marginTop: 14 }}
              onClick={() => setStep(step === 7 ? 8 : 7)}
            >
              {step === 8 ? "Editar dados comerciais" : "Avançar para Proposta"}
            </button>
          </div>
        </aside>
      </div>

      {/* Resumo compacto Mobile */}
      <div className="orc-mobile-bar safe-bottom">
        <div className="orc-mobile-bar-main">
          <div>
            <small className="orc-muted">{liveQuote.solutionName} · {liveQuote.estimatedDays}d</small>
            <strong className="orc-mobile-price">{formatProposalBRL(liveQuote.totalInvestmentCents)}</strong>
          </div>
          <div className="orc-inline-controls">
            <button
              type="button"
              className="orc-pill"
              onClick={() => setMobileSummaryOpen((v) => !v)}
              aria-expanded={mobileSummaryOpen}
            >
              {mobileSummaryOpen ? "Fechar" : "Detalhes"}
            </button>
            <button
              type="button"
              className="store-btn store-btn-primary"
              onClick={() => setStep(step < 8 ? step + 1 : 7)}
            >
              {step < 8 ? "Avançar" : "Dados"}
            </button>
          </div>
        </div>
        {mobileSummaryOpen && (
          <div className="orc-mobile-details">
            {liveQuote.breakdown
              .filter((b) => b.amountCents > 0)
              .map((b) => (
                <div key={b.id} className="orc-summary-line">
                  <span>{b.label}</span>
                  <span>{b.recurring ? `${formatProposalBRL(b.amountCents)}/mês` : formatProposalBRL(b.amountCents)}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
