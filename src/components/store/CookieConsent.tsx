"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { consentFromChoice, consentSnapshot } from "@/lib/analytics/consent";
import {
  CONSENT_CHANGE_EVENT,
  OPEN_CONSENT_EVENT,
  currentConsent,
  openConsentPreferences,
  saveConsent,
} from "@/lib/analytics/browser";

/**
 * Consentimento de cookies da loja (L5, LGPD). Regras em `src/lib/analytics/consent.ts`.
 * - Banner fixo no rodapé (não bloqueia a compra), "Recusar" e "Aceitar" com o mesmo peso.
 * - Preferências com uma opção por categoria; reabre pelo link do rodapé a qualquer momento.
 * - O servidor lê o mesmo cookie (e o Sec-GPC) e já manda o banner no HTML para quem ainda não
 *   escolheu (L6): antes ele só aparecia depois do JavaScript e virava o LCP da home (~3,7 s no
 *   Lighthouse mobile). É `position: fixed` (não desloca o layout). Se o navegador discordar do
 *   servidor, o `useSyncExternalStore` corrige depois da hidratação, sem erro.
 */

function subscribe(callback: () => void) {
  window.addEventListener(CONSENT_CHANGE_EVENT, callback);
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, callback);
}
function snapshot(): string {
  return consentSnapshot(currentConsent());
}

/** `serverSnapshot`: `consentSnapshot` calculado no servidor com o cookie da requisição. */
export function CookieConsent({
  serverSnapshot,
  hasMarketingPixels = false,
}: {
  serverSnapshot?: string;
  hasMarketingPixels?: boolean;
}) {
  const state = useSyncExternalStore(subscribe, snapshot, () => serverSnapshot ?? "server");
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsButtonRef = useRef<HTMLButtonElement>(null);
  // Fechou as preferências sem decidir: o banner volta e o foco vai para "Preferências"
  // (o botão que abriu o diálogo foi desmontado junto com o banner).
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (wasOpenRef.current && !prefsOpen) prefsButtonRef.current?.focus();
    wasOpenRef.current = prefsOpen;
  }, [prefsOpen]);

  useEffect(() => {
    const open = () => setPrefsOpen(true);
    window.addEventListener(OPEN_CONSENT_EVENT, open);
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, open);
  }, []);

  const decide = useCallback((choice: Parameters<typeof consentFromChoice>[0]) => {
    saveConsent(consentFromChoice(choice, new Date()));
    setPrefsOpen(false);
  }, []);

  if (state === "server") return null;
  const decided = state[0] === "1";

  return (
    <>
      {!decided && !prefsOpen && (
        <section className="consent-banner" aria-label="Cookies e privacidade" data-testid="consent-banner">
          <p className="consent-text">
            Usamos apenas cookies necessários para a loja funcionar. Medição de visitas e campanhas só começa
            se você autorizar; sem escolha, nada é coletado.{" "}
            {hasMarketingPixels
              ? "Pixels de anúncio só carregam se você autorizar marketing."
              : "Nenhum pixel de anúncio está ativo."}{" "}
            <Link href="/loja/privacidade#cookies">Como tratamos seus dados</Link>
          </p>
          <div className="consent-actions">
            <button
              ref={prefsButtonRef}
              type="button"
              className="consent-btn consent-btn-link"
              onClick={() => setPrefsOpen(true)}
            >
              Preferências
            </button>
            <button type="button" className="consent-btn" onClick={() => decide("reject_all")}>
              Recusar
            </button>
            <button type="button" className="consent-btn" onClick={() => decide("accept_all")}>
              Aceitar
            </button>
          </div>
        </section>
      )}
      {prefsOpen && (
        <ConsentPreferences
          initialMeasurement={state[1] === "1"}
          initialMarketing={state[2] === "1"}
          hasMarketingPixels={hasMarketingPixels}
          onClose={() => setPrefsOpen(false)}
          onSave={(prefs) => decide(prefs)}
          onRejectAll={() => decide("reject_all")}
        />
      )}
    </>
  );
}

function ConsentPreferences({
  initialMeasurement,
  initialMarketing,
  hasMarketingPixels,
  onClose,
  onSave,
  onRejectAll,
}: {
  initialMeasurement: boolean;
  initialMarketing: boolean;
  hasMarketingPixels: boolean;
  onClose: () => void;
  onSave: (prefs: { measurement: boolean; marketing: boolean }) => void;
  onRejectAll: () => void;
}) {
  const [measurement, setMeasurement] = useState(initialMeasurement);
  const [marketing, setMarketing] = useState(initialMarketing);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), a[href]',
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [onClose]);

  return (
    <div className="consent-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className="consent-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="consent-preferences"
      >
        <div className="consent-dialog-head">
          <h2 id={titleId}>Preferências de cookies</h2>
          <button type="button" className="consent-close" onClick={onClose} aria-label="Fechar preferências" data-autofocus>
            ×
          </button>
        </div>
        <p id={descId} className="consent-dialog-intro">
          Você pode mudar estas escolhas quando quiser pelo link &quot;Cookies&quot; no rodapé.
        </p>

        <ul className="consent-categories">
          <li>
            <div className="consent-category-head">
              <span className="consent-category-title">Necessários</span>
              <span className="consent-always">Sempre ativos</span>
            </div>
            <p>Sacola, favoritos, acesso ao seu pedido e esta escolha. Sem eles a loja não funciona.</p>
          </li>
          <li>
            <label className="consent-category-head">
              <span className="consent-category-title">Medição da loja</span>
              <input
                type="checkbox"
                role="switch"
                className="consent-switch"
                checked={measurement}
                onChange={(e) => setMeasurement(e.target.checked)}
                aria-describedby={`${titleId}-measurement`}
              />
            </label>
            <p id={`${titleId}-measurement`}>
              Registro sem nome nem e-mail de produtos vistos, itens na sacola, início do checkout e de qual
              link ou campanha você veio (UTM). A coleta só começa após sua autorização e os registros são
              mantidos por até 12 meses.
            </p>
          </li>
          <li>
            <label className="consent-category-head">
              <span className="consent-category-title">Marketing de terceiros</span>
              <input
                type="checkbox"
                role="switch"
                className="consent-switch"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
                aria-describedby={`${titleId}-marketing`}
              />
            </label>
            <p id={`${titleId}-marketing`}>
              {hasMarketingPixels
                ? "Pixels de anúncio e ferramentas de análise (Meta, Google ou TikTok) para mensurar campanhas. Só carregam com esta opção ligada."
                : "Pixels de anúncio e ferramentas de análise de outras empresas. Nenhuma está ativa hoje; se uma for adicionada, só carrega com esta opção ligada."}
            </p>
          </li>
        </ul>

        <div className="consent-dialog-actions">
          <button type="button" className="consent-btn" onClick={onRejectAll}>
            Recusar tudo
          </button>
          <button type="button" className="consent-btn" onClick={() => onSave({ measurement, marketing })}>
            Salvar escolhas
          </button>
        </div>
      </div>
    </div>
  );
}

/** Link do rodapé que reabre as preferências (o rodapé é Server Component). */
export function CookiePreferencesLink() {
  return (
    <button type="button" className="consent-footer-link" onClick={openConsentPreferences}>
      Cookies
    </button>
  );
}
