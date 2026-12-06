"use client";

/**
 * Atalhos de teclado personalizáveis: lista por grupo, "Alterar" grava a próxima combinação
 * pressionada (validada contra conflitos e teclas reservadas), "Padrão" restaura a ação.
 * Gravado neste navegador.
 */
import { useEffect, useRef, useState } from "react";
import { ACTIONS, bindingsFor, checkCombo, eventCombo, formatCombo, type ActionGroup, type ActionId, type ShortcutOverrides } from "@/lib/studio/workspace/shortcuts";

const GROUPS: ActionGroup[] = ["Ferramentas", "Editar", "Camada", "Exibir", "Arquivo", "Aplicativo"];

export function ShortcutsDialog({ overrides, isMac, onChange, onClose }: { overrides: ShortcutOverrides; isMac: boolean; onChange: (next: ShortcutOverrides) => void; onClose: () => void }) {
  const [recording, setRecording] = useState<ActionId | null>(null);
  const [message, setMessage] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setRecording(null);
        setMessage("Gravação cancelada.");
        return;
      }
      const combo = eventCombo(event, isMac);
      if (!combo) return;
      const check = checkCombo(combo, recording, overrides);
      if (!check.ok) {
        setMessage(`${formatCombo(combo, isMac)}: ${check.reason}`);
        return;
      }
      onChange({ ...overrides, [recording]: [check.combo] });
      setMessage(`"${ACTIONS.find((action) => action.id === recording)?.label}" agora é ${formatCombo(check.combo, isMac)}.`);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, overrides, isMac, onChange]);

  return (
    <div className="ws-modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && !recording && onClose()}>
      <div
        className="ws-dialog ws-shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ws-shortcuts-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !recording) onClose();
        }}
      >
        <header className="ws-dialog-head">
          <h2 id="ws-shortcuts-title">Atalhos de teclado</h2>
          <button ref={closeRef} type="button" className="ws-btn" onClick={onClose}>
            Fechar
          </button>
        </header>
        <p className="ws-dialog-note">
          Fixos: Espaço segura a Mão, setas movem 1 px (Shift: 10 px), Alt + roda aproxima. B, E, C, M, L, W, I, S, [ e ] ficam reservadas para as ferramentas dos próximos marcos.
        </p>
        <p className="ws-dialog-status" role="status" aria-live="polite">
          {recording ? "Pressione a nova combinação (Esc cancela)…" : message}
        </p>
        <div className="ws-shortcuts-body">
          {GROUPS.map((group) => (
            <section key={group}>
              <h3>{group}</h3>
              <table>
                <tbody>
                  {ACTIONS.filter((action) => action.group === group).map((action) => {
                    const combos = bindingsFor(action.id, overrides);
                    return (
                      <tr key={action.id} className={recording === action.id ? "recording" : undefined}>
                        <th scope="row">{action.label}</th>
                        <td>{combos.length ? combos.map((combo) => <kbd key={combo}>{formatCombo(combo, isMac)}</kbd>) : <span className="muted">sem atalho</span>}</td>
                        <td className="ws-shortcuts-actions">
                          <button type="button" className="ws-btn" onClick={() => setRecording(action.id)} aria-label={`Alterar atalho de ${action.label}`}>
                            {recording === action.id ? "Gravando…" : "Alterar"}
                          </button>
                          {overrides[action.id] ? (
                            <button
                              type="button"
                              className="ws-btn ws-btn-ghost"
                              onClick={() => {
                                const next = { ...overrides };
                                delete next[action.id];
                                onChange(next);
                                setMessage(`"${action.label}" voltou ao padrão.`);
                              }}
                            >
                              Padrão
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
        </div>
        <footer className="ws-dialog-foot">
          <button
            type="button"
            className="ws-btn"
            disabled={!Object.keys(overrides).length}
            onClick={() => {
              onChange({});
              setMessage("Todos os atalhos voltaram ao padrão.");
            }}
          >
            Restaurar todos
          </button>
        </footer>
      </div>
    </div>
  );
}
