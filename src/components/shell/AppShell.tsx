"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/Logo";
import { Icon } from "@/components/ui/Icon";
import { Toaster } from "@/components/ui/Toaster";
import { WorkspaceSwitcher, type WorkspaceOption } from "@/components/shell/WorkspaceSwitcher";
import { NAV_ITEMS, STATUS_LABEL, isActive } from "@/lib/navigation";

const PANEL_THEME_KEY = "smkon_panel_theme_v1";
type PanelTheme = "dark" | "light";

type AppShellProps = {
  children: React.ReactNode;
  userEmail: string | null;
  workspaces: WorkspaceOption[];
  activeWorkspaceId: string | null;
  signOutAction: () => Promise<void>;
};

export function AppShell({ children, userEmail, workspaces, activeWorkspaceId, signOutAction }: AppShellProps) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const [theme, setTheme] = useState<PanelTheme>("dark");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PANEL_THEME_KEY);
      const initial: PanelTheme = saved === "light" ? "light" : "dark";
      // localStorage is available only after hydration, so sync the persisted preference here.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(initial);
      document.documentElement.dataset.theme = initial;
    } catch {
      document.documentElement.dataset.theme = "dark";
    }
  }, []);

  function toggleTheme() {
    setTheme((prev) => {
      const next: PanelTheme = prev === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try {
        window.localStorage.setItem(PANEL_THEME_KEY, next);
      } catch {
        // storage indisponível
      }
      return next;
    });
  }

  // No modo claro usa exatamente a logo horizontal Matte Gold da loja; no modo escuro usa a versão clara.
  const logoVariant = "horizontal-matte" as const;

  // Fecha o menu móvel ao navegar (ajuste durante o render, sem efeito).
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  // Fecha drawer mobile ao pressionar Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <div className="app">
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

      <aside id="app-sidebar" className={menuOpen ? "app-sidebar open" : "app-sidebar"}>
        <Link href="/painel" className="app-logo app-logo-desktop" aria-label="SMKON — visão geral">
          <Logo variant={logoVariant} />
        </Link>

        <nav className="app-nav" aria-label="Módulos">
          <p className="app-nav-title">Operação</p>
          <ul>
            {NAV_ITEMS.map((item) => {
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
