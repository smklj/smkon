"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/ui/Icon";
import { Toaster } from "@/components/ui/Toaster";
import { WorkspaceSwitcher, type WorkspaceOption } from "@/components/shell/WorkspaceSwitcher";
import { canAny } from "@/lib/admin/permissions";
import { NAV_GROUPS, NAV_ITEMS, STATUS_LABEL, isActive } from "@/lib/navigation";
import { useModalA11y } from "@/lib/ui/use-modal-a11y";

const PANEL_THEME_KEY = "smkon_panel_theme_v1";
const PANEL_THEME_COOKIE = "smkon_panel_theme";
export type PanelTheme = "dark" | "light";

type AppShellProps = {
  children: React.ReactNode;
  userEmail: string | null;
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
  activeRole?: string | null;
  initialTheme?: PanelTheme;
  signOutAction: () => Promise<void>;
};

function persistThemePreference(next: PanelTheme) {
  document.documentElement.dataset.theme = next;
  try {
    window.localStorage.setItem(PANEL_THEME_KEY, next);
  } catch {
    // storage indisponível
  }
  try {
    document.cookie = `${PANEL_THEME_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
  } catch {
    // cookie indisponível
  }
}

export function AppShell({
  children,
  userEmail,
  workspaces,
  activeWorkspaceId,
  activeRole = null,
  initialTheme = "dark",
  signOutAction,
}: AppShellProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const [theme, setTheme] = useState<PanelTheme>(initialTheme);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let resolved: PanelTheme = initialTheme;
    try {
      const saved = window.localStorage.getItem(PANEL_THEME_KEY);
      if (saved === "light" || saved === "dark") resolved = saved;
    } catch {
      // mantém initialTheme vindo do cookie SSR
    }
    if (resolved !== theme) {
      // Sincroniza preferência legada de localStorage com cookie SSR quando divergente.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(resolved);
    }
    persistThemePreference(resolved);
    return () => {
      // Evita vazamento de data-theme ao sair do painel para /login ou /loja.
      delete document.documentElement.dataset.theme;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleTheme() {
    setTheme((prev) => {
      const next: PanelTheme = prev === "dark" ? "light" : "dark";
      persistThemePreference(next);
      return next;
    });
  }

  // No modo claro usa contraste alto (ink); no modo escuro usa Matte Gold.
  const logoVariant = theme === "light" ? "horizontal-ink" : "horizontal-matte";

  // Fecha o menu móvel ao navegar (ajuste durante o render, sem efeito).
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  // Acessibilidade do drawer mobile: Escape, focus trap, restauração de foco e bloqueio de scroll.
  useModalA11y(sidebarRef, menuOpen, () => setMenuOpen(false));

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (!item.requiredPermissions || item.requiredPermissions.length === 0) return true;
    if (!activeRole) return true;
    return canAny(activeRole, item.requiredPermissions);
  });

  return (
    <div className="app" data-theme={theme}>
      <a className="skip-link" href="#conteudo">Pular para o conteúdo</a>

      <header className="app-mobilebar">
        <Link href="/painel" className="app-logo" aria-label="SMKON — visão geral">
          <Logo variant={logoVariant} />
        </Link>
        <div className="app-mobile-actions">
          <button
            type="button"
            className="icon-button"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Ativar modo escuro" : "Ativar modo claro"}
            title={theme === "light" ? "Modo escuro" : "Modo claro"}
          >
            <span aria-hidden="true">{theme === "light" ? "☾" : "☀"}</span>
          </button>
          <button
            type="button"
            className="icon-button"
            aria-expanded={menuOpen}
            aria-controls="app-sidebar"
            aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name={menuOpen ? "close" : "menu"} size={20} />
          </button>
        </div>
      </header>

      <aside
        ref={sidebarRef}
        id="app-sidebar"
        tabIndex={-1}
        className={menuOpen ? "app-sidebar open" : "app-sidebar"}
        role={menuOpen ? "dialog" : undefined}
        aria-modal={menuOpen ? true : undefined}
        aria-label="Navegação principal"
      >
        <Link href="/painel" className="app-logo app-logo-desktop" aria-label="SMKON — visão geral">
          <Logo variant={logoVariant} />
        </Link>

        <nav className="app-nav" aria-label="Módulos">
          {NAV_GROUPS.map((group) => {
            const groupItems = visibleItems.filter((item) => item.group === group.id);
            if (groupItems.length === 0) return null;
            return (
              <div key={group.id} className="app-nav-group">
                <p className="app-nav-title">{group.label}</p>
                <ul>
                  {groupItems.map((item) => {
                    const active = item.href ? isActive(pathname, item.href) : false;
                    const content = (
                      <>
                        <span className="app-nav-icon" style={{ "--accent": item.accent } as React.CSSProperties}>
                          <Icon name={item.icon} />
                        </span>
                        <span className="app-nav-label">{item.label}</span>
                        {item.status !== "available" ? (
                          <span className={`app-nav-tag app-nav-tag-${item.status}`}>{item.status === "building" ? "Beta" : "Planejado"}</span>
                        ) : null}
                      </>
                    );
                    return (
                      <li key={item.area}>
                        {item.href ? (
                          <Link
                            href={item.href}
                            className={active ? "app-nav-item active" : "app-nav-item"}
                            aria-current={active ? "page" : undefined}
                          >
                            {content}
                          </Link>
                        ) : (
                          <span
                            className="app-nav-item disabled"
                            aria-disabled="true"
                            title={`${item.label}: ${STATUS_LABEL[item.status]}`}
                          >
                            {content}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="app-sidebar-footer">
          <button
            type="button"
            className="app-theme-toggle"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Mudar para modo escuro" : "Mudar para modo claro"}
          >
            <span>{theme === "light" ? "☀ Modo Claro" : "☾ Modo Escuro"}</span>
            <span className="app-theme-pill">{theme === "light" ? "Loja" : "Dark"}</span>
          </button>
          <WorkspaceSwitcher workspaces={workspaces} activeId={activeWorkspaceId} />
          {userEmail ? <p className="app-user" title={userEmail}>{userEmail}</p> : null}
          <Link href="/conta/senha" className={isActive(pathname, "/conta/senha") ? "app-nav-item active" : "app-nav-item"}>
            <span className="app-nav-icon"><Icon name="security" /></span>
            <span className="app-nav-label">Alterar senha</span>
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="app-nav-item app-signout">
              <span className="app-nav-icon"><Icon name="logout" /></span>
              <span className="app-nav-label">Sair</span>
            </button>
          </form>
        </div>
      </aside>

      {menuOpen ? <button type="button" className="app-scrim" aria-label="Fechar menu" onClick={() => setMenuOpen(false)} /> : null}

      <main id="conteudo" className="app-main">
        {children}
      </main>

      <Toaster />
    </div>
  );
}
