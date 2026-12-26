/**
 * Papéis e permissões por ação do Painel (Marco A2). Regra pura: sem React, sem Supabase.
 *
 * A mesma matriz existe no banco (`public.role_permissions`, migration
 * `20261212234700_admin_roles_audit.sql`) e é ela que a RLS e as funções `security definer`
 * consultam por `public.member_can(organização, permissão)`. O teste
 * `tests/unit/admin-permissions.test.ts` lê o seed da migration e falha se as duas divergirem.
 *
 * Papéis gravados em `organization_members.role` (valores do banco → nome na tela):
 * - owner   → Dono: tudo, inclusive papéis e remoção de membros.
 * - admin   → Administrador: opera tudo, menos papéis/remoção (continua como antes).
 * - analyst → Editor: conteúdo, Studio e evidências de produto, como já era. O valor do banco
 *   segue `analyst` para não quebrar Studio, IA e inteligência de produto. NÃO ganhou o catálogo
 *   da loja no A2: seria ampliar o privilégio de um papel existente sem decisão do owner
 *   (PENDENCIAS_MANUAIS.md); a RLS de `products` continua owner/admin.
 * - support → Atendente: pedidos (status, rastreio, dados do cliente), sem receita.
 * - finance → Financeiro: receita, pagamentos e a trilha financeira, sem dados de entrega.
 * - viewer  → Leitor: só leitura do que já era visível a qualquer membro.
 */

export const PANEL_ROLES = ["owner", "admin", "analyst", "support", "finance", "viewer"] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

export const PANEL_ROLE_LABEL: Record<PanelRole, string> = {
  owner: "Dono",
  admin: "Administrador",
  analyst: "Editor",
  support: "Atendente",
  finance: "Financeiro",
  viewer: "Leitor",
};

export const PANEL_ROLE_DESCRIPTION: Record<PanelRole, string> = {
  owner: "Tudo, inclusive papéis, remoção de membros e credenciais.",
  admin: "Opera loja, integrações, convites e auditoria. Não muda papéis.",
  analyst: "Conteúdo, Studio e evidências de produto. Sem catálogo da loja.",
  support: "Atende pedidos: status, rastreio e dados do cliente. Não vê receita.",
  finance: "Vê receita, pagamentos e a trilha financeira. Não altera pedidos.",
  viewer: "Só leitura do workspace.",
};

/** Ações que o Painel controla. Toda ação nova entra aqui e no seed da migration. */
export const PERMISSIONS = [
  "members.manage",
  "invitations.manage",
  "integrations.manage",
  "audit.read",
  "audit.read_finance",
  "store.products.write",
  "store.orders.read",
  "store.orders.update",
  "store.customers.read",
  "store.revenue.read",
  "store.coupons.write",
  "store.settings.write",
  "support.tickets.read",
  "support.tickets.write",
  "support.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABEL: Record<Permission, string> = {
  "members.manage": "Mudar papel e remover membros",
  "invitations.manage": "Convidar e revogar convites",
  "integrations.manage": "Conectar, testar e trocar credenciais de integrações",
  "audit.read": "Ver a auditoria completa",
  "audit.read_finance": "Ver a auditoria financeira",
  "store.products.write": "Cadastrar e editar produtos",
  "store.orders.read": "Ver pedidos",
  "store.orders.update": "Mudar status e rastreio de pedidos",
  "store.customers.read": "Ver nome e e-mail do cliente no pedido",
  "store.revenue.read": "Ver receita e pagamentos",
  "store.coupons.write": "Criar e desativar cupons",
  "store.settings.write": "Alterar configurações da loja",
  "support.tickets.read": "Ver tickets, histórico e painel da Central de Suporte",
  "support.tickets.write": "Responder tickets, mudar status/prioridade e registrar notas internas",
  "support.manage": "Gerenciar filas, categorias, SLA, equipe, artigos e incidentes de suporte",
};

const MATRIX: Record<PanelRole, readonly Permission[]> = {
  owner: PERMISSIONS,
  admin: PERMISSIONS.filter((permission) => permission !== "members.manage"),
  analyst: [],
  support: ["store.orders.read", "store.orders.update", "store.customers.read", "support.tickets.read", "support.tickets.write"],
  finance: ["store.orders.read", "store.revenue.read", "audit.read_finance"],
  viewer: [],
};

export function isPanelRole(value: unknown): value is PanelRole {
  return typeof value === "string" && (PANEL_ROLES as readonly string[]).includes(value);
}

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** Papel desconhecido (ou ausente) não tem permissão nenhuma: falha fechada. */
export function permissionsFor(role: unknown): readonly Permission[] {
  return isPanelRole(role) ? MATRIX[role] : [];
}

export function can(role: unknown, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

export function canAny(role: unknown, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => can(role, permission));
}

/** Pares (papel, permissão) na ordem do seed SQL — usado pelo teste de espelho. */
export function permissionPairs(): Array<[PanelRole, Permission]> {
  return PANEL_ROLES.flatMap((role) => MATRIX[role].map((permission) => [role, permission] as [PanelRole, Permission]));
}

/** Permissões que abrem a Gestão da Loja (qualquer uma basta para entrar). */
export const STORE_ADMIN_PERMISSIONS: readonly Permission[] = [
  "store.products.write",
  "store.orders.read",
  "store.coupons.write",
  "store.settings.write",
];

/** Abas da Gestão da Loja e a permissão que cada uma exige. */
export const STORE_TAB_PERMISSION = {
  produtos: "store.products.write",
  pedidos: "store.orders.read",
  metricas: "store.revenue.read",
  cupons: "store.coupons.write",
  aparencia: "store.settings.write",
  orcamentos: "store.settings.write",
} as const satisfies Record<string, Permission>;

export type StoreTab = keyof typeof STORE_TAB_PERMISSION;

export function visibleStoreTabs(role: unknown): StoreTab[] {
  return (Object.keys(STORE_TAB_PERMISSION) as StoreTab[]).filter((tab) => can(role, STORE_TAB_PERMISSION[tab]));
}

/** Papéis que o dono pode atribuir (troca de papel) e que admin/dono podem convidar. */
export const ASSIGNABLE_ROLES: readonly PanelRole[] = PANEL_ROLES;
export const INVITABLE_PANEL_ROLES: readonly PanelRole[] = PANEL_ROLES.filter((role) => role !== "owner");
