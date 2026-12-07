"use client";

/**
 * Painéis do workspace (M2): Camadas (árvore com grupos, visibilidade, renomear, arrastar
 * para reordenar), Histórico (visual, clique para voltar a qualquer passo), Propriedades
 * (da camada, do grupo ou do documento) e Versões do projeto.
 */
import { memo, useState } from "react";
import { BLEND_MODES, type BlendMode, type StudioDocument, type StudioGroup, type StudioLayer, type StudioNode } from "@/lib/studio/document/types";
import { BLEND_MODE_LABEL } from "@/lib/studio/render/blend";
import { formatBytes } from "@/lib/studio/render/tiles";
import type { CommandHistory } from "@/lib/studio/commands/history";
import { historyRows } from "@/lib/studio/commands/history";
import type { NodeFields } from "@/lib/studio/commands/commands";
import { formatVersionTime, type VersionMeta } from "@/lib/studio/workspace/versions";
import { LICENSE_STATUS_LABEL, LICENSE_STATUS_TONE } from "@/lib/media/types";
import { heightForAspect } from "@/lib/studio/media/assets";
import type { MediaInfo } from "@/lib/studio/media/cache";
import { WsIcon } from "./icons";

const TYPE_LABEL: Record<StudioNode["type"], string> = { text: "Texto", rect: "Forma", image: "Imagem", brand: "Marca", group: "Grupo" };

export function nodeLabel(node: StudioNode): string {
  if (node.name) return node.name;
  if (node.type === "text") return `“${node.text.slice(0, 28)}”`;
  return node.id;
}

// ---- Camadas ----------------------------------------------------------------------------

type LayersProps = {
  nodes: StudioNode[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onToggleHidden: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onReorder: (id: string, toIndex: number) => void;
  onContextMenu: (id: string, x: number, y: number) => void;
  onHover: (id: string | null) => void;
  /** Motivo de a imagem da camada não aparecer (M2.3), ou null. Muda junto com `mediaRev`. */
  mediaProblem?: (assetId: string) => string | null;
  mediaRev?: number;
};

function LayerRows({ nodes, depth, parentKey, props, drag, setDrag }: { nodes: StudioNode[]; depth: number; parentKey: string; props: LayersProps; drag: { id: string; parent: string } | null; setDrag: (value: { id: string; parent: string } | null) => void }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const ordered = nodes.map((node, index) => ({ node, index })).reverse();
  return (
    <>
      {ordered.map(({ node, index }) => {
        const selected = node.id === props.selectedId;
        const isGroup = node.type === "group";
        const open = isGroup && !collapsed.has(node.id);
        return (
          <li key={node.id} role="treeitem" aria-selected={selected} aria-expanded={isGroup ? open : undefined} aria-level={depth + 1}>
            <div
              className={`ws-layer${selected ? " selected" : ""}${node.hidden ? " hidden" : ""}`}
              style={{ paddingLeft: 6 + depth * 14 }}
              draggable={editing !== node.id}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", node.id);
                setDrag({ id: node.id, parent: parentKey });
              }}
              onDragEnd={() => setDrag(null)}
              onDragOver={(event) => {
                if (drag && drag.parent === parentKey && drag.id !== node.id) {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (!drag || drag.parent !== parentKey || drag.id === node.id) return;
                // Soltar na metade de cima = acima desta camada (índice maior na ordem de pintura).
                const rect = event.currentTarget.getBoundingClientRect();
                const above = event.clientY < rect.top + rect.height / 2;
                const from = nodes.findIndex((item) => item.id === drag.id);
                let to = above ? index + 1 : index;
                if (from < to) to -= 1;
                props.onReorder(drag.id, to);
                setDrag(null);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                props.onSelect(node.id);
                props.onContextMenu(node.id, event.clientX, event.clientY);
              }}
              onPointerEnter={() => props.onHover(node.id)}
              onPointerLeave={() => props.onHover(null)}
            >
              {isGroup ? (
                <button
                  type="button"
                  className={`ws-layer-twisty${open ? " open" : ""}`}
                  aria-label={open ? `Recolher ${nodeLabel(node)}` : `Expandir ${nodeLabel(node)}`}
                  onClick={() =>
                    setCollapsed((set) => {
                      const next = new Set(set);
                      if (next.has(node.id)) next.delete(node.id);
                      else next.add(node.id);
                      return next;
                    })
                  }
                >
                  <WsIcon name="chevron" size={12} />
                </button>
              ) : (
                <span className="ws-layer-twisty-space" />
              )}
              {editing === node.id ? (
                <input
                  className="ws-layer-rename"
                  defaultValue={node.name ?? ""}
                  placeholder={nodeLabel(node)}
                  aria-label="Novo nome da camada"
                  maxLength={80}
                  autoFocus
                  onBlur={(event) => {
                    setEditing(null);
                    if (event.target.value.trim() !== (node.name ?? "")) props.onRename(node.id, event.target.value.trim());
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") {
                      event.currentTarget.value = node.name ?? "";
                      event.currentTarget.blur();
                    }
                    event.stopPropagation();
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="ws-layer-name"
                  onClick={() => props.onSelect(node.id)}
                  onDoubleClick={() => setEditing(node.id)}
                  onKeyDown={(event) => {
                    if (event.key === "F2") {
                      event.preventDefault();
                      setEditing(node.id);
                    }
                  }}
                  title="Clique para selecionar; duplo clique ou F2 para renomear"
                >
                  <span className="ws-layer-type">{TYPE_LABEL[node.type]}</span>
                  <span className="ws-layer-label">{nodeLabel(node)}</span>
                  {node.blendMode && node.blendMode !== "normal" ? <span className="ws-layer-blend">{BLEND_MODE_LABEL[node.blendMode]}</span> : null}
                  {node.type === "image" && props.mediaProblem?.(node.assetId) ? (
                    <span className="ws-layer-alert" title={props.mediaProblem(node.assetId) ?? undefined} aria-label={`Imagem indisponível: ${props.mediaProblem(node.assetId)}`}>
                      <WsIcon name="alert" size={12} />
                    </span>
                  ) : null}
                  {node.locked ? (
                    <span className="ws-layer-lock" title={node.locked === "brand" ? "Travada: marca" : "Travada: posição"}>
                      <WsIcon name="lock" size={12} />
                    </span>
                  ) : null}
                </button>
              )}
              <button type="button" className="ws-layer-eye" onClick={() => props.onToggleHidden(node.id)} aria-label={node.hidden ? `Mostrar ${nodeLabel(node)}` : `Ocultar ${nodeLabel(node)}`} aria-pressed={!node.hidden}>
                <WsIcon name={node.hidden ? "eyeOff" : "eye"} size={14} />
              </button>
            </div>
            {isGroup && open ? (
              <ul role="group">
                <LayerRows nodes={(node as StudioGroup).children} depth={depth + 1} parentKey={node.id} props={props} drag={drag} setDrag={setDrag} />
              </ul>
            ) : null}
          </li>
        );
      })}
    </>
  );
}

export const LayersPanel = memo(function LayersPanel(props: LayersProps) {
  const [drag, setDrag] = useState<{ id: string; parent: string } | null>(null);
  if (!props.nodes.length) return <p className="ws-empty">Documento sem camadas. Use Texto (T), Retângulo (R) ou insira uma imagem da biblioteca.</p>;
  return (
    <ul className="ws-layers" role="tree" aria-label="Camadas, do topo para o fundo">
      <LayerRows nodes={props.nodes} depth={0} parentKey="" props={props} drag={drag} setDrag={setDrag} />
    </ul>
  );
});

// ---- Histórico --------------------------------------------------------------------------

export const HistoryPanel = memo(function HistoryPanel({ history, onJump }: { history: CommandHistory; onJump: (doneCount: number) => void }) {
  const rows = historyRows(history);
  return (
    <div className="ws-history">
      <ol className="ws-history-list" aria-label="Passos do histórico">
        {rows.map((row) => (
          <li key={row.key} className={`ws-history-${row.state}`}>
            <button type="button" onClick={() => onJump(row.doneCount)} aria-current={row.state === "atual" ? "step" : undefined}>
              {row.label}
            </button>
          </li>
        ))}
      </ol>
      <p className="ws-panel-foot">
        {history.done.length} feito(s) · {history.undone.length} desfeito(s) · {formatBytes(history.bytes)} em memória
      </p>
    </div>
  );
});

// ---- Propriedades -----------------------------------------------------------------------

type PropsPanel = {
  doc: StudioDocument;
  node: StudioNode | null;
  /** Owner/admin: edita camadas de marca (mesma regra do editor v1). */
  canEditBrand: boolean;
  error: string;
  onPatch: (id: string, after: NodeFields, label: string, field: string) => void;
  workspace: { rulers: boolean; guides: boolean; snap: boolean; guideCount: number };
  onToggle: (key: "rulers" | "guides" | "snap") => void;
  onClearGuides: () => void;
  /** Mídia da camada de imagem selecionada (M2.3). `available` = editor com biblioteca (sessão). */
  media?: { available: boolean; info: MediaInfo | null; rev: number; onRetry: (assetId: string) => void } | null;
};

const LICENSE_TONE_CLASS = { ok: "ok", warn: "alerta", danger: "erro", neutral: "neutro" } as const;

function MediaStatus({ assetId, media }: { assetId: string; media: NonNullable<PropsPanel["media"]> }) {
  const info = media.info;
  if (!media.available) return <p className="ws-hint">Entre na conta para carregar as imagens da biblioteca deste workspace.</p>;
  const state = info?.state ?? "carregando";
  return (
    <div className={`ws-media-status ws-media-${state}`} role="status" aria-live="polite">
      <div className="ws-media-line">
        <strong title={info?.name ?? assetId}>{info?.name ?? "Imagem da biblioteca"}</strong>
        {info?.licenseStatus ? <span className={`ws-badge ws-badge-${LICENSE_TONE_CLASS[LICENSE_STATUS_TONE[info.licenseStatus]]}`}>{LICENSE_STATUS_LABEL[info.licenseStatus]}</span> : null}
      </div>
      {state === "pronto" ? <span>Original {info?.width} × {info?.height} px</span> : null}
      {state === "carregando" ? <span>{info?.message ?? "Baixando a imagem…"}</span> : null}
      {state === "erro" || state === "ausente" ? (
        <span className="ws-media-problem">
          <WsIcon name="alert" size={13} />
          <span>{info?.message}</span>
          {state === "erro" ? (
            <button type="button" className="ws-btn ws-btn-ghost" onClick={() => media.onRetry(assetId)}>
              Tentar de novo
            </button>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function NumberField({ label, value, min, max, step = 1, disabled, onCommit }: { label: string; value: number; min?: number; max?: number; step?: number; disabled?: boolean; onCommit: (value: number) => void }) {
  return (
    <label className="ws-field">
      <span>{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ""}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.valueAsNumber;
          if (Number.isFinite(next)) onCommit(next);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      />
    </label>
  );
}

function ColorField({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : /^#[0-9a-f]{3}$/i.test(value) ? `#${[...value.slice(1)].map((c) => c + c).join("")}` : "#000000";
  return (
    <label className="ws-field ws-field-color">
      <span>{label}</span>
      <input type="color" value={hex} onChange={(event) => onCommit(event.target.value.toUpperCase())} />
      <code>{value.toUpperCase()}</code>
    </label>
  );
}

export const PropertiesPanel = memo(function PropertiesPanel({ doc, node, canEditBrand, error, onPatch, workspace, onToggle, onClearGuides, media = null }: PropsPanel) {
  if (!node) {
    return (
      <div className="ws-props">
        <dl className="ws-facts">
          <div><dt>Documento</dt><dd>{doc.width} × {doc.height} px</dd></div>
          <div><dt>Tipo</dt><dd>{doc.kind === "image" ? "Imagem" : doc.kind === "carousel" ? `Carrossel (${doc.pages.length} páginas)` : "Vídeo"}</dd></div>
          <div><dt>Guias</dt><dd>{workspace.guideCount}</dd></div>
        </dl>
        <fieldset className="ws-toggles">
          <legend>Exibir</legend>
          <label><input type="checkbox" checked={workspace.rulers} onChange={() => onToggle("rulers")} /> Réguas</label>
          <label><input type="checkbox" checked={workspace.guides} onChange={() => onToggle("guides")} /> Guias</label>
          <label><input type="checkbox" checked={workspace.snap} onChange={() => onToggle("snap")} /> Encaixe inteligente</label>
        </fieldset>
        <button type="button" className="ws-btn" disabled={!workspace.guideCount} onClick={onClearGuides}>
          Apagar guias
        </button>
        <p className="ws-hint">Clique numa camada para editar. Arraste a partir das réguas para criar guias.</p>
      </div>
    );
  }
  const name = nodeLabel(node);
  const patch = (field: string, value: unknown, label: string) => onPatch(node.id, { [field]: value }, `${label} ${name}`, field);
  const brandLocked = node.locked === "brand" && !canEditBrand;
  const positionLocked = !!node.locked;
  const layer = node.type === "group" ? null : (node as StudioLayer);
  return (
    <fieldset className="ws-props" disabled={brandLocked}>
      <legend className="sr-only">Propriedades de {name}</legend>
      <label className="ws-field">
        <span>Nome</span>
        <input
          key={node.id}
          defaultValue={node.name ?? ""}
          placeholder={name}
          maxLength={80}
          onBlur={(event) => event.target.value.trim() !== (node.name ?? "") && patch("name", event.target.value.trim() || undefined, "Renomear")}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      {node.locked ? (
        <p className="ws-hint ws-locked">
          <WsIcon name="lock" size={13} /> {node.locked === "brand" ? (canEditBrand ? "Elemento de marca: você é owner/admin e pode editar; o resto da equipe não." : "Elemento de marca: só owner ou admin altera.") : "Posição travada: o conteúdo ainda pode mudar."}
        </p>
      ) : null}
      {layer ? (
        <div className="ws-grid-3">
          <NumberField label="X" value={layer.x} disabled={positionLocked} onCommit={(value) => patch("x", value, "Mover")} />
          <NumberField label="Y" value={layer.y} disabled={positionLocked} onCommit={(value) => patch("y", value, "Mover")} />
          <NumberField label="Giro (°)" value={layer.rotation ?? 0} min={-360} max={360} disabled={positionLocked} onCommit={(value) => patch("rotation", value === 0 ? undefined : value, "Girar")} />
        </div>
      ) : null}
      <label className="ws-field ws-field-range">
        <span>Opacidade · {Math.round((node.opacity ?? 1) * 100)}%</span>
        <input type="range" min={0} max={100} value={Math.round((node.opacity ?? 1) * 100)} onChange={(event) => patch("opacity", Number(event.target.value) === 100 ? undefined : Number(event.target.value) / 100, "Opacidade de")} />
      </label>
      <label className="ws-field">
        <span>Mesclagem</span>
        <select value={node.blendMode ?? "normal"} onChange={(event) => patch("blendMode", event.target.value === "normal" ? undefined : (event.target.value as BlendMode), "Mesclagem de")}>
          {BLEND_MODES.map((mode) => (
            <option key={mode} value={mode}>{BLEND_MODE_LABEL[mode]}</option>
          ))}
        </select>
      </label>
      {layer?.type === "text" ? (
        <>
          <label className="ws-field">
            <span>Texto{layer.bind ? " (vinculado ao produto: não editável aqui)" : ""}</span>
            <textarea value={layer.text} rows={3} maxLength={2000} disabled={!!layer.bind} onChange={(event) => patch("text", event.target.value, "Texto de")} onKeyDown={(event) => event.stopPropagation()} />
          </label>
          <div className="ws-grid-2">
            <NumberField label="Tamanho" value={layer.size} min={4} max={1000} onCommit={(value) => patch("size", value, "Tamanho de")} />
            <NumberField label="Peso" value={layer.weight ?? 400} min={100} max={900} step={100} onCommit={(value) => patch("weight", value, "Peso de")} />
          </div>
          <ColorField label="Cor" value={layer.color} onCommit={(value) => patch("color", value, "Cor de")} />
          <label className="ws-field">
            <span>Alinhamento</span>
            <select value={layer.anchor ?? "start"} onChange={(event) => patch("anchor", event.target.value === "start" ? undefined : event.target.value, "Alinhamento de")}>
              <option value="start">Início</option>
              <option value="middle">Centro</option>
              <option value="end">Fim</option>
            </select>
          </label>
        </>
      ) : null}
      {layer?.type === "rect" ? (
        <>
          <div className="ws-grid-3">
            <NumberField label="Largura" value={layer.width} min={0} disabled={positionLocked || !!layer.fitText} onCommit={(value) => patch("width", value, "Largura de")} />
            <NumberField label="Altura" value={layer.height} min={0} disabled={positionLocked} onCommit={(value) => patch("height", value, "Altura de")} />
            <NumberField label="Raio" value={layer.radius ?? 0} min={0} onCommit={(value) => patch("radius", value || undefined, "Raio de")} />
          </div>
          {layer.fill ? <ColorField label="Preenchimento" value={layer.fill} onCommit={(value) => patch("fill", value, "Preenchimento de")} /> : null}
        </>
      ) : null}
      {layer?.type === "image" ? (
        <>
          {media ? <MediaStatus assetId={layer.assetId} media={media} /> : null}
          <div className="ws-grid-2">
            <NumberField label="Largura" value={layer.width} min={1} disabled={positionLocked} onCommit={(value) => patch("width", value, "Largura de")} />
            <NumberField label="Altura" value={layer.height} min={1} disabled={positionLocked} onCommit={(value) => patch("height", value, "Altura de")} />
          </div>
          <label className="ws-field">
            <span>Encaixe na caixa</span>
            <select value={layer.fit ?? "cover"} onChange={(event) => patch("fit", event.target.value === "cover" ? undefined : event.target.value, "Encaixe de")}>
              <option value="cover">Cobrir (preenche e corta)</option>
              <option value="contain">Conter (mostra inteira)</option>
            </select>
          </label>
          <button
            type="button"
            className="ws-btn"
            disabled={positionLocked || media?.info?.state !== "pronto" || !media.info.width || !media.info.height}
            onClick={() => {
              const info = media?.info;
              if (info?.width && info.height) patch("height", heightForAspect(layer.width, { width: info.width, height: info.height }), "Proporção da imagem em");
            }}
            title="Ajusta a altura da caixa à proporção original da imagem (a largura fica)"
          >
            Proporção da imagem
          </button>
        </>
      ) : null}
      {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
    </fieldset>
  );
});

// ---- Versões ----------------------------------------------------------------------------

const EMPTY_SET: ReadonlySet<string> = new Set();

const KIND_LABEL: Record<VersionMeta["kind"], string> = { manual: "Manual", auto: "Automática", restauracao: "Antes de restaurar", conflito: "Conflito" };

function whereLabel(version: VersionMeta, pending: ReadonlySet<string>, cloudOn: boolean): string {
  if (version.local && version.cloud) return "aqui e na nuvem";
  if (version.cloud) return "na nuvem";
  if (!cloudOn) return "neste navegador";
  return pending.has(version.uid) ? "aqui · na fila da nuvem" : "só neste navegador";
}

export const VersionsPanel = memo(function VersionsPanel({
  versions,
  busy,
  onSave,
  onRestore,
  pending = EMPTY_SET,
  cloudOn = false,
}: {
  versions: VersionMeta[] | null;
  busy: boolean;
  onSave: (label: string) => void;
  onRestore: (version: VersionMeta) => void;
  pending?: ReadonlySet<string>;
  cloudOn?: boolean;
}) {
  const [label, setLabel] = useState("");
  return (
    <div className="ws-versions">
      <form
        className="ws-version-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(label.trim() || "Versão manual");
          setLabel("");
        }}
      >
        <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Nome da versão (opcional)" maxLength={80} aria-label="Nome da versão" onKeyDown={(event) => event.stopPropagation()} />
        <button type="submit" className="ws-btn" disabled={busy}>
          Salvar versão
        </button>
      </form>
      {versions === null ? <p className="muted">Lendo versões…</p> : null}
      {versions?.length === 0 ? <p className="ws-empty">Sem versões ainda. Uma automática é gravada a cada 5 min de edição.</p> : null}
      {versions?.length ? (
        <ol className="ws-version-list">
          {versions.map((version) => (
            <li key={version.uid}>
              <div>
                <strong>{version.label}</strong>
                <span>
                  {KIND_LABEL[version.kind]} · {formatVersionTime(version.savedAt)} · {formatBytes(version.bytes)} · {whereLabel(version, pending, cloudOn)}
                </span>
              </div>
              <button type="button" className="ws-btn ws-btn-ghost" disabled={busy} onClick={() => onRestore(version)} aria-label={`Restaurar ${version.label} de ${formatVersionTime(version.savedAt)}`}>
                Restaurar
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
});
