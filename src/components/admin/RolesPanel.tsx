import {
  PANEL_ROLES,
  PANEL_ROLE_DESCRIPTION,
  PANEL_ROLE_LABEL,
  PERMISSIONS,
  PERMISSION_LABEL,
  can,
} from "@/lib/admin/permissions";

/**
 * Matriz de papéis × ações (Marco A2). Mesma fonte que o servidor usa
 * (`src/lib/admin/permissions.ts`) e espelho de `public.role_permissions` no banco.
 */
export function RolesPanel() {
  return (
    <div className="roles-table-wrap">
      <table className="roles-table" aria-label="Permissões de cada papel do workspace">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>Ação</th>
            {PANEL_ROLES.map((role) => (
              <th scope="col" key={role} title={PANEL_ROLE_DESCRIPTION[role]}>
                {PANEL_ROLE_LABEL[role]}
                <small>{PANEL_ROLE_DESCRIPTION[role].split(".")[0]}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSIONS.map((permission) => (
            <tr key={permission}>
              <th scope="row">{PERMISSION_LABEL[permission]}</th>
              {PANEL_ROLES.map((role) =>
                can(role, permission) ? (
                  <td key={role}>
                    <span className="roles-yes" aria-hidden="true">✓</span>
                    <span className="sr-only">Sim</span>
                  </td>
                ) : (
                  <td key={role}>
                    <span className="roles-no" aria-hidden="true">—</span>
                    <span className="sr-only">Não</span>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
