/**
 * Workspace profissional do Content Studio (M2): matriz tela ↔ canvas, zoom ancorado,
 * réguas, encaixe, atalhos, paleta, docas, versões, árvore e histórico por comandos.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { OFFICIAL_POST_PRESETS } from "../../src/lib/content/smart-post-generator.ts";
import { postPackageToScene } from "../../src/lib/scene/templates/smkon-post.ts";
import { migrateSceneToStudio, serializeStudioDocument } from "../../src/lib/studio/document/migrate.ts";
import { flattenLayers, parseStudioDocument } from "../../src/lib/studio/document/schema.ts";
import type { StudioDocument, StudioNode } from "../../src/lib/studio/document/types.ts";
import { cloneWithNewIds, collectIds, findNode, insertNode, locateNode, removeNode, reorderNode, uniqueNodeId } from "../../src/lib/studio/document/tree.ts";
import { insertNodeCommand, patchFromDoc, removeNodeCommand, reorderNodeCommand, replaceDocumentCommand } from "../../src/lib/studio/commands/commands.ts";
import { canRedo, canUndo, createHistory, execute, historyRows, jumpTo, redo, undo } from "../../src/lib/studio/commands/history.ts";
import { buildStressDocument } from "../../src/lib/studio/render/stress.ts";
import {
  canvasPlacement,
  canvasToScreen,
  clampPan,
  fitViewport,
  formatZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  parseZoomInput,
  screenToCanvas,
  steppedZoom,
  visibleDocRect,
  wheelZoomFactor,
  zoomAt,
  type Viewport,
} from "../../src/lib/studio/workspace/viewport.ts";
import { rulerStep, rulerTicks, sanitizeGuides } from "../../src/lib/studio/workspace/rulers.ts";
import { measureGaps, snapMove } from "../../src/lib/studio/workspace/snapping.ts";
import { ACTIONS, buildKeymap, checkCombo, eventCombo, formatCombo, normalizeCombo, sanitizeOverrides } from "../../src/lib/studio/workspace/shortcuts.ts";
import { fuzzyMatch, rankItems } from "../../src/lib/studio/workspace/palette.ts";
import { DEFAULT_DOCK, movePanel, sanitizeDock, toggleCollapsed } from "../../src/lib/studio/workspace/dock.ts";
import { AUTO_VERSION_INTERVAL_MS, shouldAutoVersion, versionsToPrune, type VersionMeta } from "../../src/lib/studio/workspace/versions.ts";

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

function postDoc(): StudioDocument {
  const key = Object.keys(OFFICIAL_POST_PRESETS)[0];
  return migrateSceneToStudio(postPackageToScene(OFFICIAL_POST_PRESETS[key]));
}

// ---- viewport ---------------------------------------------------------------------------

test("viewport: tela ↔ canvas é ida e volta exata e o zoom fica ancorado no cursor", () => {
  const v: Viewport = { zoom: 0.37, x: 113.5, y: -42 };
  for (const p of [{ x: 0, y: 0 }, { x: 540, y: 675 }, { x: -20, y: 1350 }]) {
    const back = screenToCanvas(v, canvasToScreen(v, p));
    close(back.x, p.x);
    close(back.y, p.y);
  }
  const anchor = { x: 731, y: 402 };
  const before = screenToCanvas(v, anchor);
  for (const zoom of [0.05, 1, 3.3, 32]) {
    const next = zoomAt(v, zoom, anchor);
    const after = screenToCanvas(next, anchor);
    close(after.x, before.x, 1e-9);
    close(after.y, before.y, 1e-9);
  }
  assert.equal(zoomAt(v, 1000, anchor).zoom, MAX_ZOOM);
  assert.equal(zoomAt(v, 0, anchor).zoom, MIN_ZOOM);
});

test("viewport: roda e pinça, degraus, enquadrar e limitar o pan", () => {
  close(wheelZoomFactor(-100) * wheelZoomFactor(100), 1);
  assert.ok(wheelZoomFactor(-100) > 1.2 && wheelZoomFactor(-100) < 1.3, "100 px de roda ≈ ×1,25");
  assert.ok(wheelZoomFactor(-3, 1) > 1, "deltaMode linha também aproxima");
  assert.ok(wheelZoomFactor(-10000) <= Math.pow(2, 400 / 310) + 1e-9, "salto grande é limitado");
  assert.equal(steppedZoom(1, 1), 1.5);
  assert.equal(steppedZoom(1, -1), 0.6667);
  assert.equal(steppedZoom(0.7, -1), 0.6667);
  assert.equal(steppedZoom(MAX_ZOOM, 1), MAX_ZOOM);

  const fit = fitViewport({ width: 1080, height: 1350 }, { width: 1000, height: 800 }, 40);
  close(fit.zoom, 720 / 1350);
  close(fit.x + (1080 * fit.zoom) / 2, 500, 1);
  close(fit.y, 40, 1);

  const doc = { width: 1000, height: 1000 };
  const area = { width: 800, height: 600 };
  const far = clampPan({ zoom: 1, x: 5000, y: -9000 }, doc, area, 48);
  assert.equal(far.x, 800 - 48);
  assert.equal(far.y, 48 - 1000);
  const ok: Viewport = { zoom: 1, x: 10, y: 20 };
  assert.equal(clampPan(ok, doc, area), ok, "pan dentro do limite devolve o mesmo objeto");
});

test("viewport: canvas só na parte visível, alinhado ao pixel do monitor, e a vista certa do documento", () => {
  const doc = { width: 1080, height: 1350 };
  const area = { width: 1000, height: 700 };
  const v: Viewport = { zoom: 0.5, x: 100.3, y: -200.7 };
  const placement = canvasPlacement(v, area, doc, 2)!;
  assert.ok(placement, "documento visível");
  // Bordas em múltiplos de 0,5 px CSS (= pixel do monitor com dpr 2).
  for (const edge of [placement.css.x, placement.css.y, placement.css.x + placement.css.width, placement.css.y + placement.css.height]) close((edge * 2) % 1, 0, 1e-9);
  assert.equal(placement.css.y, 0, "corta no topo da área");
  // A vista é exatamente o retângulo de tela levado ao documento.
  const tl = screenToCanvas(v, { x: placement.css.x, y: placement.css.y });
  close(placement.view.x, tl.x);
  close(placement.view.y, tl.y);
  close(placement.view.width, placement.css.width / v.zoom);
  close(placement.view.height, placement.css.height / v.zoom);
  assert.equal(canvasPlacement({ zoom: 1, x: 5000, y: 0 }, area, doc, 1), null, "fora da área: sem canvas");
  const visible = visibleDocRect(v, area, doc)!;
  close(visible.y, 401.4, 1e-9);
  close(visible.x, 0);
});

test("viewport: rótulo e campo de zoom", () => {
  assert.equal(formatZoom(1), "100%");
  assert.equal(formatZoom(0.0625), "6,3%");
  assert.equal(formatZoom(32), "3200%");
  assert.equal(parseZoomInput("150"), 1.5);
  assert.equal(parseZoomInput(" 25 % "), 0.25);
  assert.equal(parseZoomInput("2x"), 2);
  assert.equal(parseZoomInput("1,5x"), 1.5);
  assert.equal(parseZoomInput("99999"), MAX_ZOOM);
  assert.equal(parseZoomInput("abc"), null);
});

// ---- réguas e guias ---------------------------------------------------------------------

test("réguas: passo redondo que respeita o espaçamento mínimo em qualquer zoom", () => {
  for (const zoom of [0.02, 0.1, 0.37, 1, 2.5, 8, 32]) {
    const step = rulerStep(zoom, 64);
    assert.ok(step.major * zoom >= 64 || step.major === 1, `zoom ${zoom}: ${step.major}`);
    assert.ok([1, 2, 5].includes(Math.round(step.major / 10 ** Math.floor(Math.log10(step.major)))), `passo ${step.major} é 1-2-5`);
    assert.ok(step.major % step.minor === 0 && Number.isInteger(step.minor));
  }
  assert.deepEqual(rulerStep(1, 64), { major: 100, minor: 10 });
  const ticks = rulerTicks(-35, 120, { major: 50, minor: 10 });
  assert.deepEqual(
    ticks.filter((tick) => tick.major).map((tick) => tick.value),
    [0, 50, 100],
  );
  assert.equal(ticks[0].value, -30);
  assert.equal(rulerTicks(0, 1e9, { major: 10, minor: 1 }).length, 0, "intervalo absurdo não trava a tela");
  assert.deepEqual(sanitizeGuides([{ id: "g1", axis: "x", position: 10.123 }, { id: "g2", axis: "z", position: 1 }, null, { id: "g3", axis: "y", position: Infinity }]), [
    { id: "g1", axis: "x", position: 10.12 },
  ]);
});

// ---- encaixe ----------------------------------------------------------------------------

test("encaixe: borda, centro e guia puxam dentro do limiar e desenham a linha", () => {
  const ctx = { doc: { width: 1000, height: 800 }, others: [{ x: 600, y: 100, width: 200, height: 100 }], guides: [{ id: "g", axis: "y" as const, position: 500 }] };
  // Borda esquerda a 3 px da direita da outra camada? Não: encaixa na esquerda dela (600) pela borda direita.
  const near = snapMove({ x: 497, y: 120, width: 100, height: 50 }, ctx, { threshold: 6 });
  assert.equal(near.dx, 3, "borda direita (597) → 600");
  assert.ok(near.lines.some((line) => line.axis === "x" && line.position === 600 && line.kind === "camada"));
  // Centro do documento.
  const center = snapMove({ x: 448, y: 300, width: 100, height: 100 }, ctx, { threshold: 6 });
  assert.equal(center.dx, 2);
  assert.ok(center.lines.some((line) => line.axis === "x" && line.position === 500 && line.kind === "documento"));
  // Guia horizontal: a borda de baixo (497) encaixa em 500.
  const guide = snapMove({ x: 10, y: 447, width: 40, height: 50 }, ctx, { threshold: 6 });
  assert.equal(guide.dy, 3);
  assert.ok(guide.lines.some((line) => line.kind === "guia" && line.axis === "y"));
  // Longe de tudo: nada muda; encaixe desligado por tipo.
  assert.deepEqual(snapMove({ x: 130, y: 330, width: 20, height: 20 }, ctx, { threshold: 6 }), { dx: 0, dy: 0, lines: [] });
  assert.equal(snapMove({ x: 448, y: 300, width: 100, height: 100 }, ctx, { threshold: 6, toDocument: false }).dx, 0);
});

test("encaixe: medidas até as vizinhas que se sobrepõem e até a borda do documento", () => {
  const ctx = { doc: { width: 1000, height: 800 }, others: [{ x: 0, y: 100, width: 100, height: 100 }, { x: 400, y: 0, width: 100, height: 50 }], guides: [] };
  const gaps = measureGaps({ x: 150, y: 120, width: 100, height: 40 }, ctx);
  const left = gaps.find((gap) => gap.axis === "x" && gap.to === 150)!;
  assert.equal(left.value, 50, "até a camada da esquerda");
  close(left.at, 140);
  const right = gaps.find((gap) => gap.axis === "x" && gap.from === 250)!;
  assert.equal(right.value, 750, "sem vizinha à direita: até a borda");
  const top = gaps.find((gap) => gap.axis === "y" && gap.to === 120)!;
  assert.equal(top.value, 120, "a de cima não se sobrepõe em x: mede até a borda");
  const under = measureGaps({ x: 420, y: 90, width: 40, height: 40 }, ctx).find((gap) => gap.axis === "y" && gap.to === 90)!;
  assert.equal(under.value, 40, "abaixo da camada do topo");
});

// ---- atalhos ----------------------------------------------------------------------------

test("atalhos: forma canônica, evento → combinação (Windows e mac) e exibição", () => {
  assert.equal(normalizeCombo("shift+mod+z"), null, "modificador desconhecido em minúscula é recusado");
  assert.equal(normalizeCombo("Shift+Mod+z"), "Mod+Shift+Z");
  assert.equal(normalizeCombo("Mod++"), "Mod++");
  assert.equal(normalizeCombo("Cmd+K"), "Mod+K");
  const key = (over: Partial<Parameters<typeof eventCombo>[0]>) => ({ key: "", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over });
  assert.equal(eventCombo(key({ key: "z", code: "KeyZ", ctrlKey: true }), false), "Mod+Z");
  assert.equal(eventCombo(key({ key: "z", code: "KeyZ", metaKey: true }), true), "Mod+Z");
  assert.equal(eventCombo(key({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }), false), "Mod+Shift+Z");
  assert.equal(eventCombo(key({ key: "!", code: "Digit1", shiftKey: true }), false), "Shift+1");
  assert.equal(eventCombo(key({ key: "+", code: "Equal", ctrlKey: true, shiftKey: true }), false), "Mod++");
  assert.equal(eventCombo(key({ key: "=", code: "Equal", ctrlKey: true }), false), "Mod+=");
  assert.equal(eventCombo(key({ key: "v", code: "KeyV" }), false), "V");
  assert.equal(eventCombo(key({ key: "Delete", code: "Delete" }), false), "Delete");
  assert.equal(eventCombo(key({ key: "Shift", code: "ShiftLeft", shiftKey: true }), false), null);
  assert.equal(formatCombo("Mod+Shift+Z", true), "⌘⇧Z");
  assert.equal(formatCombo("Mod+Shift+Z", false), "Ctrl+Shift+Z");
  assert.equal(formatCombo("Mod++", false), "Ctrl++");
});

test("atalhos: mapa padrão sem conflito, personalização validada e reservas dos próximos marcos", () => {
  const keymap = buildKeymap({});
  const all = ACTIONS.flatMap((action) => action.defaults.map((combo) => normalizeCombo(combo)));
  assert.equal(new Set(all).size, all.length, "nenhuma combinação padrão repetida");
  assert.equal(keymap.get("Mod+Z"), "edit.undo");
  assert.equal(keymap.get("V"), "tool.move");
  assert.equal(keymap.get("Mod+K"), "app.palette");
  assert.deepEqual(checkCombo("Mod+Z", "app.palette", {}), { ok: false, reason: 'Já usado em "Desfazer".' });
  assert.equal(checkCombo("B", "tool.move", {}).ok, false, "B é do pincel (M5)");
  assert.equal(checkCombo("Space", "tool.hand", {}).ok, false);
  assert.deepEqual(checkCombo("alt+P", "app.palette", {}), { ok: false, reason: "Combinação inválida." });
  assert.deepEqual(checkCombo("Alt+P", "app.palette", {}), { ok: true, combo: "Alt+P" });
  const overrides = sanitizeOverrides({ "app.palette": ["Alt+P", "Alt+P", "lixo+"], "edit.undo": [], desconhecida: ["X"] });
  assert.deepEqual(overrides, { "app.palette": ["Alt+P"], "edit.undo": [] });
  const custom = buildKeymap(overrides);
  assert.equal(custom.get("Alt+P"), "app.palette");
  assert.equal(custom.get("Mod+K"), undefined, "o padrão substituído sai do mapa");
  assert.equal(custom.get("Mod+Z"), undefined, "ação sem atalho");
});

// ---- paleta e docas ---------------------------------------------------------------------

test("paleta: busca aproximada sem acento, início de palavra primeiro", () => {
  assert.ok(fuzzyMatch("desf", "Desfazer"));
  assert.ok(fuzzyMatch("historico", "Mostrar Histórico"));
  assert.equal(fuzzyMatch("xyz", "Desfazer"), null);
  const ranked = rankItems("aj", ["Trazer para frente", "Ajustar à tela", "Apagar guias"], (item) => item);
  assert.equal(ranked[0].item, "Ajustar à tela");
  assert.equal(rankItems("", ["b", "a"], (item) => item).map((r) => r.item).join(), "b,a", "sem consulta mantém a ordem");
});

test("docas: mover entre lados, recolher e sanear o que vem do armazenamento", () => {
  const moved = movePanel(DEFAULT_DOCK, "historico", "right", 0);
  assert.deepEqual(moved.left, ["camadas"]);
  assert.deepEqual(moved.right, ["historico", "propriedades", "versoes"]);
  assert.deepEqual(toggleCollapsed(toggleCollapsed(DEFAULT_DOCK, "versoes"), "versoes").collapsed, []);
  const fixed = sanitizeDock({ left: ["camadas", "camadas", "x"], right: ["versoes"], collapsed: ["historico", "zzz"] });
  assert.deepEqual(fixed.left, ["camadas", "historico"]);
  assert.deepEqual(fixed.right, ["versoes", "propriedades"]);
  assert.deepEqual(fixed.collapsed, ["historico"]);
  assert.deepEqual(sanitizeDock(null), DEFAULT_DOCK);
});

// ---- versões ----------------------------------------------------------------------------

test("versões: automática a cada 5 min com mudança e limpeza por tipo", () => {
  assert.equal(shouldAutoVersion(null, 1000, true), true);
  assert.equal(shouldAutoVersion(0, AUTO_VERSION_INTERVAL_MS - 1, true), false);
  assert.equal(shouldAutoVersion(0, AUTO_VERSION_INTERVAL_MS, true), true);
  assert.equal(shouldAutoVersion(0, AUTO_VERSION_INTERVAL_MS * 10, false), false);
  const versions: VersionMeta[] = Array.from({ length: 6 }, (_, i) => ({ uid: `v${i + 1}`, savedAt: 1000 + i, kind: i % 2 ? "manual" : "auto", label: "", bytes: 1, local: true, cloud: false }));
  assert.deepEqual(versionsToPrune(versions, { manual: 2, auto: 1, restauracao: 1, conflito: 1 }).sort(), ["v1", "v2", "v3"]);
});

// ---- árvore -----------------------------------------------------------------------------

test("árvore v2: localizar, inserir, remover, reordenar e duplicar com ids novos", () => {
  const doc = buildStressDocument(30);
  const nodes = doc.pages[0].nodes;
  const group = nodes.find((node) => node.type === "group")!;
  assert.ok(group && group.type === "group");
  const child = group.children[0];
  assert.deepEqual(locateNode(nodes, child.id), { parentId: group.id, index: 0 });
  const removed = removeNode(nodes, child.id);
  assert.equal(findNode(removed.nodes, child.id), null);
  assert.ok(findNode(nodes, child.id), "original intacto");
  const back = insertNode(removed.nodes, removed.location, removed.node);
  assert.deepEqual(back, nodes);
  const last = nodes.length - 1;
  const moved = reorderNode(nodes, nodes[0].id, last);
  assert.equal(moved[last].id, nodes[0].id);
  // Os nós que não mudaram são os mesmos objetos (memo do render continua valendo).
  assert.equal(moved[0], nodes[1]);
  const copy = cloneWithNewIds(group, nodes);
  const ids = collectIds(nodes);
  for (const id of collectIds([copy])) assert.ok(!ids.has(id), `id novo: ${id}`);
  assert.equal(uniqueNodeId(nodes, "Título Ação!"), "titulo-acao");
  assert.equal(uniqueNodeId([{ id: "texto", type: "group", children: [] } as StudioNode], "texto"), "texto-2");
});

// ---- histórico por comandos -----------------------------------------------------------

test("histórico: fazer, desfazer, refazer e pular voltam exatamente ao documento", () => {
  const doc = postDoc();
  const validate = (value: StudioDocument) => parseStudioDocument(value);
  const layers = flattenLayers(doc.pages[0].nodes);
  const target = layers.find((layer) => !layer.locked)!;
  let h = createHistory(doc);
  const move = patchFromDoc(h.doc, target.id, { x: target.x + 40, y: target.y - 10 }, "Mover")!;
  h = execute(h, move, { validate, now: 0 });
  const hide = patchFromDoc(h.doc, target.id, { hidden: true }, "Ocultar")!;
  h = execute(h, hide, { validate, now: 5000 });
  const dup = cloneWithNewIds(target, h.doc.pages[0].nodes);
  h = execute(h, insertNodeCommand({ node: dup, location: { parentId: null, index: 0 }, label: "Duplicar" }), { validate, now: 9000 });
  h = execute(h, reorderNodeCommand(h.doc, dup.id, 2, "Ordem")!, { validate, now: 12000 });
  h = execute(h, removeNodeCommand(h.doc, target.id, "Excluir"), { validate, now: 15000 });
  assert.equal(h.done.length, 5);
  const finalText = serializeStudioDocument(h.doc);
  h = jumpTo(h, 0, { validate });
  assert.equal(serializeStudioDocument(h.doc), serializeStudioDocument(doc), "volta ao original");
  assert.equal(canUndo(h), false);
  h = jumpTo(h, 5, { validate });
  assert.equal(serializeStudioDocument(h.doc), finalText, "refaz tudo");
  h = undo(h, { validate });
  assert.ok(findNode(h.doc.pages[0].nodes, target.id), "excluir desfeito");
  assert.equal(canRedo(h), true);
  const rows = historyRows(h);
  assert.deepEqual(rows.map((row) => row.state), ["base", "feito", "feito", "feito", "atual", "desfeito"]);
  h = redo(h, { validate });
  assert.equal(findNode(h.doc.pages[0].nodes, target.id), null);
  // Comando novo depois de desfazer descarta o refazer.
  h = undo(h, { validate });
  h = execute(h, patchFromDoc(h.doc, target.id, { opacity: 0.5 }, "Opacidade")!, { validate, now: 30000 });
  assert.equal(canRedo(h), false);
  assert.equal(patchFromDoc(h.doc, target.id, { opacity: 0.5 }, "Nada"), null, "patch sem mudança não vira passo");
});

test("histórico: arrastos e cutucadas seguidas fundem, documento inválido não entra, memória tem teto", () => {
  const doc = postDoc();
  const validate = (value: StudioDocument) => parseStudioDocument(value);
  const target = flattenLayers(doc.pages[0].nodes).find((layer) => !layer.locked)!;
  let h = createHistory(doc);
  for (let i = 1; i <= 10; i++) {
    h = execute(h, patchFromDoc(h.doc, target.id, { x: target.x + i }, "Cutucar", { mergeKey: `nudge:${target.id}` })!, { validate, now: i * 300 });
  }
  assert.equal(h.done.length, 1, "10 cutucadas dentro da janela = 1 passo");
  h = undo(h, { validate });
  assert.equal(flattenLayers(h.doc.pages[0].nodes).find((layer) => layer.id === target.id)!.x, target.x, "desfaz para antes da primeira");
  h = redo(h, { validate });
  h = execute(h, patchFromDoc(h.doc, target.id, { x: 1 }, "Cutucar", { mergeKey: `nudge:${target.id}` })!, { validate, now: 999_999 });
  assert.equal(h.done.length, 2, "fora da janela vira passo novo");

  const before = h;
  assert.throws(() => execute(h, patchFromDoc(h.doc, target.id, { opacity: 7 }, "Inválido")!, { validate }), /opacity/);
  assert.equal(h, before, "histórico intacto depois do erro");

  let small = createHistory(doc);
  for (let i = 0; i < 40; i++) small = execute(small, patchFromDoc(small.doc, target.id, { x: i * 3 + 1 }, `Passo ${i}`)!, { validate, now: i * 10_000, limitBytes: 4000 });
  assert.ok(small.bytes <= 4000, `${small.bytes} bytes`);
  assert.ok(small.dropped > 0 && small.done.length + small.dropped === 40);
  assert.match(historyRows(small)[0].label, /passos antigos liberados/);
});

test("histórico: trocar o documento inteiro (template, versão) é um passo desfazível", () => {
  const a = postDoc();
  const b = buildStressDocument(10);
  let h = createHistory(a);
  h = execute(h, replaceDocumentCommand(a, b, "Abrir cena de carga"), { validate: parseStudioDocument });
  assert.equal(h.doc.width, b.width);
  h = undo(h);
  assert.equal(h.doc, a);
});

test("histórico: 10 mil comandos em tempo e memória medidos", () => {
  const doc = buildStressDocument(50);
  const target = flattenLayers(doc.pages[0].nodes)[25];
  let h = createHistory(doc);
  const started = performance.now();
  for (let i = 0; i < 10_000; i++) h = execute(h, patchFromDoc(h.doc, target.id, { x: (i % 500) + 1 }, "Mover")!, { now: i * 10_000 });
  const ms = performance.now() - started;
  const undoStart = performance.now();
  h = jumpTo(h, 0);
  const undoMs = performance.now() - undoStart;
  assert.equal(h.doc.pages[0].nodes.length, doc.pages[0].nodes.length);
  assert.ok(h.bytes === 0 && h.undone.length === 10_000);
  const perStep = h.undone.reduce((total, entry) => total + entry.command.bytes, 0) / 10_000;
  console.log(`# histórico: 10.000 comandos em ${ms.toFixed(0)} ms; desfazer tudo em ${undoMs.toFixed(0)} ms; ~${perStep.toFixed(0)} bytes por passo`);
  assert.ok(perStep < 400, "cada passo guarda só o que mudou");
});

test("travas v2: sem owner/admin, camada e grupo de marca são intocáveis e a trava de posição não sai", async () => {
  const { assertStudioLocksRespected } = await import("../../src/lib/studio/document/locks.ts");
  const doc = parseStudioDocument({
    schema: 2,
    kind: "image",
    width: 1080,
    height: 1080,
    pages: [
      {
        id: "p1",
        nodes: [
          { id: "fundo", type: "rect", x: 0, y: 0, width: 1080, height: 1080, fill: "#000000", locked: "position" },
          { id: "logo", type: "rect", x: 10, y: 10, width: 100, height: 40, fill: "#FFFFFF", locked: "brand" },
          { id: "marca", type: "group", locked: "brand", children: [{ id: "selo", type: "rect", x: 0, y: 0, width: 10, height: 10, fill: "#FF0000" }] },
          { id: "titulo", type: "text", text: "Oi", font: "body", size: 40, color: "#FFFFFF", x: 100, y: 200 },
        ],
      },
    ],
  });
  const member = { allowBrand: false };
  const run = (after: StudioDocument) => () => assertStudioLocksRespected(doc, after, member);
  const patch = (id: string, fields: Record<string, unknown>) => execute(createHistory(doc), patchFromDoc(doc, id, fields, "x")!).doc;
  assert.doesNotThrow(run(patch("titulo", { x: 300 })), "camada livre muda");
  assert.throws(run(patch("logo", { hidden: true })), /marca/);
  assert.throws(run(patch("logo", { blendMode: "multiply" })), /marca/, "campos da v2 também contam");
  assert.throws(run(patch("marca", { opacity: 0.2 })), /grupo "marca"/);
  assert.throws(run(patch("fundo", { x: 5 })), /posição travada/);
  assert.throws(run(patch("fundo", { locked: undefined })), /owner ou admin/);
  assert.doesNotThrow(run(patch("titulo", { locked: "position" })), "travar é livre");
  assert.throws(run(execute(createHistory(doc), removeNodeCommand(doc, "logo", "x")).doc), /marca/);
  assert.doesNotThrow(() => assertStudioLocksRespected(doc, patch("logo", { hidden: true }), { allowBrand: true }), "owner/admin pode");
});
