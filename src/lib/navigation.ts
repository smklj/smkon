import type { IconName } from "@/components/ui/Icon";
import type { Permission } from "./admin/permissions.ts";

export type ModuleStatus = "available" | "building" | "planned";
export type NavGroupId = "operacao" | "criacao" | "comercial" | "admin";

export type NavItem = {
  area: string;
  label: string;
  href: string | null;
  icon: IconName;
  status: ModuleStatus;
  group: NavGroupId;
  /** Permissões mínimas para exibir/acessar o módulo (quando restrito). */
  requiredPermissions?: readonly Permission[];
  /** Cor de destaque usada só no indicador do módulo (uso estratégico de cor, acessível em ambos os temas). */
  accent: string;
  summary: string;
};

export const NAV_GROUPS: ReadonlyArray<{ id: NavGroupId; label: string }> = [
  { id: "operacao", label: "Operação" },
  { id: "criacao", label: "Criação" },
  { id: "comercial", label: "Comercial & Suporte" },
  { id: "admin", label: "Administração" },
];

/**
 * Módulos do SMKON e seu estado real de implementação.
 * Atualize o status somente quando a funcionalidade estiver validada.
 */
export const NAV_ITEMS: NavItem[] = [
  { area: "01", label: "Visão geral", href: "/painel", icon: "overview", status: "available", group: "operacao", accent: "var(--gold-ink)", summary: "Indicadores e fila de aprovação do workspace." },
  { area: "03b", label: "Aprovações", href: "/aprovacoes", icon: "check", status: "available", group: "operacao", accent: "var(--ok)", summary: "Caixa única de aprovação humana: roteiros, publicações, rascunhos e licenças." },
  { area: "04", label: "Agentes de IA", href: "/agentes", icon: "agents", status: "building", group: "operacao", accent: "var(--info)", summary: "Execuções Planner → Executor → Verifier com limites, allowlist e kill switch. Executor do servidor ainda não ativo." },
  { area: "03", label: "Content Studio", href: "/studio", icon: "content", status: "available", group: "criacao", accent: "var(--gold-ink)", summary: "Roteiros, versões, aprovação humana da versão exata e calendário em dry-run." },
  { area: "03c", label: "Calendário", href: "/calendario", icon: "clock", status: "available", group: "criacao", accent: "var(--info)", summary: "Agenda de publicações e verificação dry-run por canal." },
  { area: "06", label: "Mídia e licenças", href: "/midia", icon: "legal", status: "building", group: "criacao", accent: "var(--warn)", summary: "Mídia privada e licenças de uso exigidas na publicação. Disclosure e LGPD a seguir." },
  { area: "09", label: "Loja Virtual", href: "/admin/loja", icon: "store", status: "available", group: "comercial", requiredPermissions: ["store.products.write", "store.orders.read", "store.coupons.write", "store.settings.write"], accent: "var(--gold-ink)", summary: "Gestão completa da loja: produtos físicos, digitais, Shopee, pedidos, frete e pagamentos." },
  { area: "02", label: "Produtos", href: "/produtos", icon: "products", status: "building", group: "comercial", accent: "var(--info)", summary: "Catálogo persistente com evidências verificadas e score explicável. Sem coleta automática ainda." },
  { area: "10", label: "Central de Suporte", href: "/admin/suporte", icon: "support", status: "available", group: "comercial", requiredPermissions: ["support.tickets.read"], accent: "var(--warn)", summary: "Tickets, filas, SLA, base de conhecimento, incidentes, satisfação e triagem assistiva." },
  { area: "05", label: "Financeiro", href: "/financeiro", icon: "finance", status: "building", group: "admin", requiredPermissions: ["store.revenue.read"], accent: "var(--ok)", summary: "Comissões de afiliado com ciclo de vida e ledger. Vendas próprias e mídia sem ingestão ainda." },
  { area: "07", label: "Audiência e CRM", href: "/audiencia", icon: "audience", status: "building", group: "admin", requiredPermissions: ["invitations.manage"], accent: "var(--warn)", summary: "Contatos com base legal, consentimento com prova e pedidos do titular (LGPD). Sem envio de mensagens." },
  { area: "08", label: "Segurança e admin", href: "/admin", icon: "security", status: "available", group: "admin", accent: "var(--danger)", summary: "Modelo operacional, papéis, auditoria e integrações." },
];

export const STATUS_LABEL: Record<ModuleStatus, string> = {
  available: "Disponível",
  building: "Em construção",
  planned: "Planejado",
};

export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/admin") {
    return (
      pathname === "/admin" ||
      (pathname.startsWith("/admin/") &&
        !pathname.startsWith("/admin/loja") &&
        !pathname.startsWith("/admin/suporte"))
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
