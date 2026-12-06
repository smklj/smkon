/**
 * Regrava a folha dourada do compositor a partir da referência em CPU.
 * Só rode quando a MUDANÇA DE RESULTADO for intencional (e explique no PR):
 *   node tests/golden/studio/generate.ts
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { compositeReference } from "../../../src/lib/studio/render/reference.ts";
import { encodePng } from "../../helpers/png.ts";
import { assembleSheet, GOLDEN_TEXTURES, goldenScenes } from "./scenes.ts";

const images = goldenScenes().map((scene) => compositeReference(scene.spec, GOLDEN_TEXTURES));
const sheet = assembleSheet(images);
const target = fileURLToPath(new URL("./studio-compositor.png", import.meta.url));
writeFileSync(target, encodePng(sheet.width, sheet.height, sheet.data));
console.log(`Folha dourada: ${images.length} cenas, ${sheet.width}×${sheet.height} → ${target}`);
