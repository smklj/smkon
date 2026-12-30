"use client";

/**
 * Paleta de comandos (Ctrl+K / ⌘K): todas as ações do workspace e as camadas do documento,
 * com busca aproximada, setas para navegar, Enter para executar e Esc para fechar.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { rankItems } from "@/lib/studio/workspace/palette";
import { useModalA11y } from "@/lib/ui/use-modal-a11y";

export type PaletteItem = { id: string; label: string; group: string; hint?: string; disabled?: boolean };

function highlight(label: string, positions: number[]) {
  if (!positions.length) return label;
  const set = new Set(positions);
  return [...label].map((char, index) => (set.has(index) ? <mark key={index}>{char}</mark> : <span key={index}>{char}</span>));
}

export function CommandPalette({ items, onRun, onClose }: { items: PaletteItem[]; onRun: (item: PaletteItem) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const results = useMemo(() => rankItems(query, items, (item) => `${item.label} ${item.group}`, 60), [query, items]);

  useModalA11y(dialogRef, true, onClose);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(index: number) {
    const item = results[index]?.item;
    if (!item || item.disabled) return;
    onClose();
    onRun(item);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(results.length - 1, index + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(active);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div className="ws-modal-backdrop" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={dialogRef} tabIndex={-1} className="ws-palette" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <input
          ref={inputRef}
          className="ws-palette-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          placeholder="Digite um comando ou o nome de uma camada…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul ref={listRef} id={listId} className="ws-palette-list" role="listbox" aria-label="Resultados">
          {results.length === 0 ? <li className="ws-palette-empty">Nada encontrado para “{query}”.</li> : null}
          {results.map(({ item, positions }, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              aria-disabled={item.disabled || undefined}
              className={index === active ? "active" : undefined}
              onPointerMove={() => setActive(index)}
              onClick={() => run(index)}
            >
              <span className="ws-palette-group">{item.group}</span>
              <span className="ws-palette-label">{query ? highlight(item.label, positions.filter((p) => p < item.label.length)) : item.label}</span>
              {item.hint ? <kbd>{item.hint}</kbd> : null}
            </li>
          ))}
        </ul>
        <p className="ws-palette-foot">↑↓ navegar · Enter executar · Esc fechar</p>
      </div>
    </div>
  );
}
