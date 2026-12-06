/**
 * Shaders GLSL ES 3.00 do compositor WebGL2 (M1).
 *
 * Espelham blend.ts e color.ts linha a linha (mesmos índices de modo, mesma ordem de
 * operações). Qualquer mudança aqui precisa da mesma mudança lá: o teste de GPU
 * compara o resultado com a referência em CPU para os 16 modos nos dois espaços.
 */

const COMMON = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
`;

const COLOR = /* glsl */ `
float srgbToLinear(float c) { return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4); }
float linearToSrgb(float c) {
  if (c <= 0.0) return 0.0;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}
vec3 srgbToLinear3(vec3 c) { return vec3(srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b)); }
vec3 linearToSrgb3(vec3 c) { return vec3(linearToSrgb(c.r), linearToSrgb(c.g), linearToSrgb(c.b)); }
// Linhas da matriz de color.ts (LINEAR_SRGB_TO_P3); o GLSL monta mat3 por colunas.
const mat3 SRGB_TO_P3 = mat3(
  0.8224621, 0.0331941, 0.0170827,
  0.177538, 0.9668058, 0.0723974,
  0.0, 0.0, 0.9105199
);
`;

export const LAYER_VERTEX = /* glsl */ `${COMMON}
in vec2 a_unit;
uniform mat3 u_matrix;
out vec2 v_uv;
void main() {
  vec3 p = u_matrix * vec3(a_unit, 1.0);
  gl_Position = vec4(p.xy, 0.0, 1.0);
  v_uv = a_unit;
}
`;

export const BLEND_FUNCTIONS = /* glsl */ `
float bMultiply(float b, float s) { return b * s; }
float bScreen(float b, float s) { return b + s - b * s; }
float bHardLight(float b, float s) { return s <= 0.5 ? bMultiply(b, 2.0 * s) : bScreen(b, 2.0 * s - 1.0); }
float bColorDodge(float b, float s) {
  if (b == 0.0) return 0.0;
  if (s >= 1.0) return 1.0;
  return min(1.0, b / (1.0 - s));
}
float bColorBurn(float b, float s) {
  if (b >= 1.0) return 1.0;
  if (s <= 0.0) return 0.0;
  return 1.0 - min(1.0, (1.0 - b) / s);
}
float bSoftLight(float b, float s) {
  if (s <= 0.5) return b - (1.0 - 2.0 * s) * b * (1.0 - b);
  float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b);
  return b + (2.0 * s - 1.0) * (d - b);
}
float separable(int mode, float b, float s) {
  if (mode == 0) return s;
  if (mode == 1) return bMultiply(b, s);
  if (mode == 2) return bScreen(b, s);
  if (mode == 3) return bHardLight(s, b);
  if (mode == 4) return min(b, s);
  if (mode == 5) return max(b, s);
  if (mode == 6) return bColorDodge(b, s);
  if (mode == 7) return bColorBurn(b, s);
  if (mode == 8) return bHardLight(b, s);
  if (mode == 9) return bSoftLight(b, s);
  if (mode == 10) return abs(b - s);
  return b + s - 2.0 * b * s; // 11 exclusion
}
float lum(vec3 c) { return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }
vec3 clipColor(vec3 c) {
  float l = lum(c);
  float n = min(min(c.r, c.g), c.b);
  float x = max(max(c.r, c.g), c.b);
  if (n < 0.0) c = l + ((c - l) * l) / (l - n);
  if (x > 1.0) c = l + ((c - l) * (1.0 - l)) / (x - l);
  return c;
}
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
float sat(vec3 c) { return max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b); }
vec3 setSat(vec3 c, float s) {
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  if (mx <= mn) return vec3(0.0);
  return ((c - mn) * s) / (mx - mn);
}
vec3 blendColor(int mode, vec3 cb, vec3 cs) {
  if (mode == 12) return setLum(setSat(cs, sat(cb)), lum(cb));
  if (mode == 13) return setLum(setSat(cb, sat(cs)), lum(cb));
  if (mode == 14) return setLum(cs, lum(cb));
  if (mode == 15) return setLum(cb, lum(cs));
  return vec3(separable(mode, cb.r, cs.r), separable(mode, cb.g, cs.g), separable(mode, cb.b, cs.b));
}
// blend.ts → compositePixel (src já com a opacidade aplicada).
vec4 composite(int mode, vec4 dst, vec4 src) {
  float as = src.a;
  float ab = dst.a;
  if (as <= 0.0) return dst;
  vec3 cs = src.rgb / as;
  vec3 mixed = cs;
  if (mode != 0 && ab > 0.0) {
    vec3 cb = dst.rgb / ab;
    mixed = (1.0 - ab) * cs + ab * blendColor(mode, cb, cs);
  }
  return vec4(as * mixed + (1.0 - as) * dst.rgb, as + ab * (1.0 - as));
}
`;

/**
 * Camada ou grupo sobre o acumulador.
 * u_srcKind 0: textura de camada (RGBA8 sRGB, pré-multiplicada no upload).
 * u_srcKind 1: buffer de grupo (pré-multiplicado, já no espaço de trabalho).
 * u_useBackdrop 0: mesclagem Normal pelo hardware (ONE, ONE_MINUS_SRC_ALPHA).
 */
export const LAYER_FRAGMENT = /* glsl */ `${COMMON}
${COLOR}
${BLEND_FUNCTIONS}
in vec2 v_uv;
uniform sampler2D u_src;
uniform sampler2D u_backdrop;
uniform int u_srcKind;
uniform int u_blend;
uniform int u_useBackdrop;
uniform int u_working;
uniform float u_opacity;
out vec4 outColor;
void main() {
  vec4 t = texture(u_src, v_uv);
  vec4 src;
  if (u_srcKind == 0) {
    float a = t.a;
    vec3 c = a > 0.0 ? t.rgb / a : vec3(0.0);
    if (u_working == 1) c = srgbToLinear3(c);
    src = vec4(c * a, a);
  } else {
    src = t;
  }
  src *= u_opacity;
  if (u_useBackdrop == 0) {
    outColor = src;
    return;
  }
  vec4 dst = texelFetch(u_backdrop, ivec2(gl_FragCoord.xy), 0);
  outColor = composite(u_blend, dst, src);
}
`;

/** Triângulo que cobre a tela inteira, sem buffer de vértices. */
export const FULLSCREEN_VERTEX = /* glsl */ `${COMMON}
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * Acumulador → destino final: tira a pré-multiplicação, codifica no espaço de saída,
 * aplica o fundo (xadrez ou cor) e grava pré-multiplicado (tela) ou reto (exportação).
 */
export const PRESENT_FRAGMENT = /* glsl */ `${COMMON}
${COLOR}
uniform sampler2D u_acc;
uniform int u_working;
uniform int u_output;
uniform int u_flipY;
uniform int u_straight;
uniform int u_bgKind;
uniform float u_checker;
uniform vec3 u_bgColor;
uniform vec2 u_offset;
uniform vec2 u_size;
out vec4 outColor;
void main() {
  vec2 fc = gl_FragCoord.xy - u_offset;
  ivec2 p = ivec2(fc);
  if (u_flipY == 1) p.y = int(u_size.y) - 1 - p.y;
  vec4 acc = texelFetch(u_acc, p, 0);
  float a = min(1.0, acc.a);
  vec3 rgb = a > 0.0 ? acc.rgb / a : vec3(0.0);
  if (u_output == 0) {
    if (u_working == 1) rgb = linearToSrgb3(rgb);
  } else {
    vec3 lin = u_working == 1 ? rgb : srgbToLinear3(rgb);
    rgb = linearToSrgb3(SRGB_TO_P3 * lin);
  }
  if (u_bgKind != 0) {
    vec3 bg = u_bgColor;
    if (u_bgKind == 1) {
      vec2 cell = floor((vec2(p) + 0.5) / u_checker);
      float light = mod(cell.x + cell.y, 2.0) < 0.5 ? 1.0 : 0.0;
      bg = vec3(mix(${(0x1e / 255).toFixed(8)}, ${(0x2a / 255).toFixed(8)}, light));
    }
    rgb = rgb * a + bg * (1.0 - a);
    a = 1.0;
  }
  rgb = clamp(rgb, 0.0, 1.0);
  outColor = u_straight == 1 ? vec4(rgb, a) : vec4(rgb * a, a);
}
`;
