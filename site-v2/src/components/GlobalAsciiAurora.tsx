import { useEffect, useLayoutEffect, useRef } from "react";
import { useTheme } from "@site/lib/theme";

/**
 * High-Craft Single-Pass GPU WebGL2 + Pixel-Exact Retina 20-Symbol ASCII Aurora.
 * - Renders the full rotated FBM_ROT domain-warped aurora curtains + subtle film grain
 *   AND a 1:1 physical-pixel-exact IBM Plex Mono 20-glyph texture atlas (gl.NEAREST)
 *   in ONE single WebGL2 pass (0 2D drawImage loops, preserveDrawingBuffer: false).
 * - Smoothly dims after scrolling past the hero/landing page (glow 1.0 -> 0.50,
 *   crisp ASCII 1.0 -> 0.58) and yields cleanly to the rising Bayer planet at #download.
 */

// 20-glyph organic ASCII density ramp (whisper mist -> directional shimmer -> bright aurora crest)
const GLYPHS = [
  "·", ".", "`", "'", ",", "-", "~", ":", ";", "^",
  "/", "\\", "|", "+", "=", "x", "*", "%", "#", "@",
] as const;

const GLYPH_COUNT = GLYPHS.length;

const VERT_SHADER_SRC = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SHADER_SRC = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform vec2 u_cellPx;
uniform float u_time;
uniform float u_scroll;
uniform vec2 u_pointer;
uniform float u_pointerStrength;
uniform float u_isLight;
uniform float u_isNarrow;
uniform float u_glowDim;
uniform float u_asciiDim;
uniform sampler2D u_glyphAtlas;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, 0.60, -0.60, 0.80);

// Rotated 3-octave FBM preserves full silky organic drapery without axis-aligned blotches
float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.54;
  for (int i = 0; i < 3; i++) {
    value += amp * vnoise(p);
    p = FBM_ROT * p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec2 invRes = 1.0 / max(u_resolution, vec2(1.0));
  // Top-left physical pixel coordinates for 1:1 pixel-exact Retina glyph sampling
  vec2 fragPx = vec2(gl_FragCoord.x - 0.5, (u_resolution.y - gl_FragCoord.y) - 0.5);
  vec2 uv = (fragPx + 0.5) * invRes;
  float aspect = u_resolution.x * invRes.y;

  float t = u_time * 0.068;
  float sc = u_scroll * 1.45;

  // --- 1. Full Two-Stage Rotated Domain-Warped Silk Aurora Curtains ---
  vec2 flowP = vec2(uv.x * 2.05, uv.y * 1.45 + sc * 0.55);
  vec2 q = vec2(
    fbm(flowP + vec2(t * 0.42, -t * 0.22)),
    fbm(flowP + vec2(5.2 - t * 0.30, 1.3 + t * 0.18))
  );

  vec2 dPtr = (uv - u_pointer) * vec2(aspect, 1.0);
  float ptrDist2 = dot(dPtr, dPtr);
  float ptrWake = exp(-ptrDist2 * 6.4) * u_pointerStrength;
  vec2 ptrShift = dPtr * ptrWake * 0.16;

  vec2 r = vec2(
    fbm(flowP + 2.25 * q + vec2(1.7 + t * 0.26, 9.2 - t * 0.15) - ptrShift),
    fbm(flowP + 2.25 * q + vec2(8.3 - t * 0.18, 2.8 + t * 0.22) + ptrShift * 0.65)
  );
  float silk = fbm(flowP + 1.80 * r + vec2(t * 0.14, -t * 0.09));

  // Scroll-weaving S-curve primary curtain + counter-weaving secondary ribbon
  float slope = cos(sc * 1.25) * mix(0.42, 0.34, u_isNarrow);
  float yCenter = 0.44 + 0.10 * sin(sc * 0.95);
  float spine = yCenter + slope * (uv.x - 0.5) - 0.09 * sin(uv.x * 4.4 + sc * 1.65 - 0.3);

  float warpOffset = (r.x - 0.5) * 0.16 + (q.y - 0.5) * 0.085 + (silk - 0.5) * 0.05;
  float d = uv.y - spine + warpOffset;

  float widen = 0.86 + 0.52 * sin(uv.x * 3.14159) + 0.22 * uv.x;
  float sigmaUp = mix(0.105, 0.085, u_isNarrow) * widen;
  float sigmaDown = mix(0.225, 0.18, u_isNarrow) * widen;
  float sigma = d < 0.0 ? sigmaUp : sigmaDown;
  float ribbonBody = exp(-(d * d) / (2.0 * sigma * sigma));

  float coreSigma = mix(0.044, 0.036, u_isNarrow) * (0.9 + 0.35 * uv.x);
  float ridgeCore = exp(-(d * d) / (2.0 * coreSigma * coreSigma));

  float spine2 = 0.58 - slope * 0.65 * (uv.x - 0.5) + 0.11 * cos(uv.x * 3.6 - sc * 1.3 + 0.7);
  float d2 = uv.y - spine2 + (q.x - 0.5) * 0.095;
  float foldSigma = mix(0.135, 0.105, u_isNarrow);
  float secondaryFold = exp(-(d2 * d2) / (2.0 * foldSigma * foldSigma)) * 0.62;

  float bodyDensity = ribbonBody * (0.58 + 0.62 * silk);
  float foldDensity = secondaryFold * (0.48 + 0.54 * r.y);
  float crestDensity = ridgeCore * (0.54 + 0.72 * smoothstep(0.24, 0.80, silk));
  float ptrBoost = ptrWake * (0.28 + 0.72 * clamp(ribbonBody + secondaryFold + 0.24, 0.0, 1.0));

  // Luminous Dark Observatory palette
  vec3 darkIndigo = vec3(0.082, 0.145, 0.325);
  vec3 darkCobalt = vec3(0.180, 0.365, 0.785);
  vec3 darkGlacier = vec3(0.515, 0.800, 0.990);
  vec3 darkLavender = vec3(0.620, 0.545, 0.870);

  float darkLavMix = clamp(foldDensity * 0.82 * (0.45 + 0.55 * r.y), 0.0, 0.48);
  float darkCrestMix = clamp(crestDensity * 0.88 + ptrBoost * 0.55, 0.0, 1.0);
  vec3 darkColor = mix(darkIndigo, darkCobalt, smoothstep(0.04, 0.70, bodyDensity + foldDensity * 0.45));
  darkColor = mix(darkColor, darkLavender, darkLavMix);
  darkColor = mix(darkColor, darkGlacier, darkCrestMix * 0.82);
  float darkAlpha = clamp(bodyDensity * 0.42 + foldDensity * 0.26 + crestDensity * 0.32 + ptrBoost * 0.18, 0.0, 0.68);

  // Crisp Light Daylight Paper palette
  vec3 lightMist = vec3(0.540, 0.680, 0.935);
  vec3 lightCobalt = vec3(0.235, 0.415, 0.805);
  vec3 lightGlacier = vec3(0.410, 0.625, 0.935);
  vec3 lightLilac = vec3(0.530, 0.490, 0.800);

  float lightLavMix = clamp(foldDensity * 0.75, 0.0, 0.42);
  float lightCrestMix = clamp(crestDensity * 0.75 + ptrBoost * 0.45, 0.0, 1.0);
  vec3 lightColor = mix(lightMist, lightCobalt, smoothstep(0.06, 0.74, bodyDensity + crestDensity * 0.4));
  lightColor = mix(lightColor, lightLilac, lightLavMix);
  lightColor = mix(lightColor, lightGlacier, lightCrestMix * 0.58);
  float lightAlpha = clamp(bodyDensity * 0.21 + foldDensity * 0.14 + crestDensity * 0.16 + ptrBoost * 0.10, 0.0, 0.34);

  vec3 glowCol = mix(darkColor, lightColor, u_isLight);
  float glowA = mix(darkAlpha, lightAlpha, u_isLight);

  // Subtle animated micro film grain masked strictly inside the aurora curtains
  float grainTick = floor(u_time * 14.0);
  vec2 grainPos = gl_FragCoord.xy + vec2(grainTick * 37.17, grainTick * 19.43);
  float grain = (hash21(grainPos) * 0.65 + hash21(grainPos * 0.5 + vec2(11.3, 27.9)) * 0.35) - 0.5;
  float grainMask = smoothstep(0.025, 0.18, glowA);
  float grainStrength = mix(0.022, 0.015, u_isLight);
  glowCol = clamp(glowCol + grain * (grainStrength * 1.7) * grainMask, 0.0, 1.0);
  glowA = clamp(glowA + grain * grainStrength * grainMask, 0.0, 0.72) * u_glowDim;

  vec3 outPremul = glowCol * glowA;
  float outA = glowA;

  // --- 2. 1:1 Physical-Pixel-Exact Retina 20-Symbol IBM Plex Mono ASCII Layer ---
  vec2 cellIdx = floor(fragPx / u_cellPx);
  vec2 inCellPx = mod(fragPx, u_cellPx);
  vec2 cUv = (cellIdx + 0.5) * u_cellPx * invRes;

  float tAsc = u_time * 0.42;
  float nyPhase = cUv.y * 3.8 + sc * 0.9;
  float cSpine1 = yCenter + slope * (cUv.x - 0.5) - 0.09 * sin(cUv.x * 4.4 + sc * 1.65 - 0.3);
  float cWarp =
    0.032 * sin(cUv.x * 5.6 + nyPhase - tAsc * 0.9) +
    0.016 * cos(cUv.x * 10.2 - cUv.y * 4.8 + tAsc * 0.65);
  float cd1 = cUv.y - cSpine1 + cWarp;
  float cWiden = 0.88 + 0.48 * sin(cUv.x * 3.14159);
  float cSig1 = (cd1 < 0.0 ? 0.072 : 0.145) * cWiden;
  float cBody1 = exp(-(cd1 * cd1) / (2.0 * cSig1 * cSig1));
  float cCore1 = exp(-(cd1 * cd1) / (2.0 * 0.03 * 0.03));

  float cSpine2 = 0.58 - slope * 0.65 * (cUv.x - 0.5) + 0.11 * cos(cUv.x * 3.6 - sc * 1.3 + 0.7);
  float cd2 = cUv.y - cSpine2 + 0.025 * cos(cUv.x * 6.4 - nyPhase + tAsc * 0.7);
  float cBody2 = exp(-(cd2 * cd2) / (2.0 * 0.095 * 0.095)) * 0.64;

  float cSwell =
    0.72 +
    0.28 * sin(cUv.x * 6.6 + cUv.y * 3.4 - tAsc * 1.15 + sin(cUv.x * 12.4 - cUv.y * 8.2 - tAsc * 0.6) * 0.75);
  float cCluster = max(
    0.12,
    0.70 +
      0.22 * sin(cUv.x * 10.8 + cUv.y * 5.2 + sc * 0.8) * cos(cUv.x * 6.2 - cUv.y * 7.8) +
      0.08 * cos(cUv.x * 17.4 - cUv.y * 12.2)
  );
  float lum = (cCore1 * 0.52 + cBody1 * 0.50 + cBody2 * 0.40) * cSwell * cCluster;

  vec2 cPtr = (cUv - u_pointer) * vec2(aspect, 1.0);
  lum += exp(-dot(cPtr, cPtr) * 18.0) * 0.24 * u_pointerStrength;

  // Deterministic per-cell jitter matching original 2D jitterGrid exactly
  float jitter = fract(sin(cellIdx.x * 127.1 + cellIdx.y * 311.7) * 43758.5453);
  float threshold = 0.118 + jitter * 0.135;

  if (lum > threshold) {
    float norm = clamp((lum - 0.118) / 0.86, 0.0, 0.999);
    float waveShift = (jitter - 0.5) * 2.4 + sin(cUv.x * 23.0 + cUv.y * 17.0 - tAsc * 2.4) * 1.1;
    float gIdx = clamp(floor(norm * 19.0 + waveShift + 0.5), 0.0, 19.0);

    // Exact texel center lookup (1:1 physical pixel mapping, zero bilinear blur!)
    vec2 atlasSize = vec2(20.0 * u_cellPx.x, u_cellPx.y);
    vec2 texelPos = vec2(gIdx * u_cellPx.x + inCellPx.x + 0.5, inCellPx.y + 0.5);
    float glyphCov = texture(u_glyphAtlas, texelPos / atlasSize).a;

    // Crisp 4-tier tonal ramp matching original Halcyon Dark & Light ink hierarchy
    float tier = floor(norm * 4.0);
    vec3 dCol = tier < 1.0
      ? vec3(0.455, 0.620, 0.878)
      : tier < 2.0
        ? vec3(0.573, 0.761, 0.973)
        : tier < 3.0
          ? vec3(0.714, 0.871, 1.000)
          : vec3(0.878, 0.949, 1.000);
    float dA = tier < 1.0 ? 0.18 : tier < 2.0 ? 0.30 : tier < 3.0 ? 0.44 : 0.60;

    vec3 lCol = tier < 1.0
      ? vec3(0.204, 0.329, 0.596)
      : tier < 2.0
        ? vec3(0.149, 0.267, 0.541)
        : tier < 3.0
          ? vec3(0.110, 0.220, 0.494)
          : vec3(0.071, 0.165, 0.408);
    float lA = tier < 1.0 ? 0.12 : tier < 2.0 ? 0.20 : tier < 3.0 ? 0.30 : 0.42;

    vec3 gCol = mix(dCol, lCol, u_isLight);
    float gA = mix(dA, lA, u_isLight) * glyphCov * u_asciiDim;

    outPremul = gCol * gA + outPremul * (1.0 - gA);
    outA = gA + outA * (1.0 - gA);
  }

  fragColor = vec4(outPremul, outA);
}
`;

interface GlState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vertShader: WebGLShader;
  fragShader: WebGLShader;
  vbo: WebGLBuffer;
  vao: WebGLVertexArrayObject | null;
  glyphTex: WebGLTexture | null;
  uResolution: WebGLUniformLocation | null;
  uCellPx: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uScroll: WebGLUniformLocation | null;
  uPointer: WebGLUniformLocation | null;
  uPointerStrength: WebGLUniformLocation | null;
  uIsLight: WebGLUniformLocation | null;
  uIsNarrow: WebGLUniformLocation | null;
  uGlowDim: WebGLUniformLocation | null;
  uAsciiDim: WebGLUniformLocation | null;
  uGlyphAtlas: WebGLUniformLocation | null;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Renders the 20 IBM Plex Mono glyphs at EXACT integer physical pixel dimensions
 * (`cellPxW x cellPxH`) so the fragment shader samples them 1:1 via gl.NEAREST
 * with zero bilinear blur or scaling distortion.
 */
function buildPixelExactGlyphAtlas(
  cellPxW: number,
  cellPxH: number,
  dpr: number,
  isNarrow: boolean
): HTMLCanvasElement {
  const atlas = document.createElement("canvas");
  atlas.width = GLYPH_COUNT * cellPxW;
  atlas.height = cellPxH;

  const ctx = atlas.getContext("2d", { alpha: true });
  if (ctx) {
    ctx.clearRect(0, 0, atlas.width, atlas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cssFontSize = isNarrow ? 10.5 : 11.5;
    const physFontSize = Math.round(cssFontSize * dpr * 10) / 10;
    ctx.font = `500 ${physFontSize}px "IBM Plex Mono", "Cascadia Mono", ui-monospace, monospace`;
    ctx.fillStyle = "#eef6ff";
    for (let g = 0; g < GLYPH_COUNT; g++) {
      ctx.fillText(GLYPHS[g], g * cellPxW + cellPxW * 0.5, cellPxH * 0.52);
    }
  }
  return atlas;
}

function uploadGlyphAtlas(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture | null,
  cellPxW: number,
  cellPxH: number,
  dpr: number,
  isNarrow: boolean
) {
  if (!tex || cellPxW <= 0 || cellPxH <= 0) return;
  const atlasCanvas = buildPixelExactGlyphAtlas(cellPxW, cellPxH, dpr, isNarrow);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // 1:1 physical pixel lookup -> razor-sharp Retina typography with zero blur
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
}

const DARK_GLYPH_TIERS = [
  "rgba(116, 158, 224, 0.18)",
  "rgba(146, 194, 248, 0.30)",
  "rgba(182, 222, 255, 0.44)",
  "rgba(224, 242, 255, 0.60)",
] as const;

const LIGHT_GLYPH_TIERS = [
  "rgba(52, 84, 152, 0.12)",
  "rgba(38, 68, 138, 0.20)",
  "rgba(28, 56, 126, 0.30)",
  "rgba(18, 42, 104, 0.42)",
] as const;

/**
 * Pre-bakes a 4-tier x 20-glyph Retina sprite atlas for the 2D canvas fallback,
 * matching the WebGL2 shader's exact Dark/Light RGB hierarchy and alpha tiers.
 * Rebuilt only on resize, theme toggle, or font load so per-frame drawing is
 * pure 1:1 physical-pixel drawImage blits with zero per-frame allocations.
 */
function buildTieredGlyphAtlas2d(
  cellPxW: number,
  cellPxH: number,
  dpr: number,
  isNarrow: boolean,
  isLight: boolean
): HTMLCanvasElement {
  const atlas = document.createElement("canvas");
  atlas.width = GLYPH_COUNT * cellPxW;
  atlas.height = 4 * cellPxH;

  const ctx = atlas.getContext("2d", { alpha: true });
  if (ctx) {
    ctx.clearRect(0, 0, atlas.width, atlas.height);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const cssFontSize = isNarrow ? 10.5 : 11.5;
    const physFontSize = Math.round(cssFontSize * dpr * 10) / 10;
    ctx.font = `500 ${physFontSize}px "IBM Plex Mono", "Cascadia Mono", ui-monospace, monospace`;

    const tiers = isLight ? LIGHT_GLYPH_TIERS : DARK_GLYPH_TIERS;
    for (let tier = 0; tier < 4; tier++) {
      ctx.fillStyle = tiers[tier];
      const cy = tier * cellPxH + cellPxH * 0.52;
      for (let g = 0; g < GLYPH_COUNT; g++) {
        ctx.fillText(GLYPHS[g], g * cellPxW + cellPxW * 0.5, cy);
      }
    }
  }
  return atlas;
}

function drawAuroraLobe2d(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  rgb: string,
  peakAlpha: number
) {
  if (peakAlpha <= 0.002 || rx <= 0 || ry <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.scale(rx, ry);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, `rgba(${rgb}, ${peakAlpha.toFixed(4)})`);
  grad.addColorStop(0.48, `rgba(${rgb}, ${(peakAlpha * 0.44).toFixed(4)})`);
  grad.addColorStop(0.82, `rgba(${rgb}, ${(peakAlpha * 0.1).toFixed(4)})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function initWebGl2(canvas: HTMLCanvasElement): GlState | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "default",
      preserveDrawingBuffer: false,
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  const vertShader = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER_SRC);
  if (!vertShader) return null;
  const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SHADER_SRC);
  if (!fragShader) {
    gl.deleteShader(vertShader);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  gl.attachShader(program, vertShader);
  gl.attachShader(program, fragShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  const vbo = gl.createBuffer();
  if (!vbo) {
    gl.deleteProgram(program);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    return null;
  }

  const vao = gl.createVertexArray();
  if (vao) gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(program, "a_pos");
  if (posLoc >= 0) {
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  }

  const glyphTex = gl.createTexture();

  gl.useProgram(program);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);

  const uGlyphAtlas = gl.getUniformLocation(program, "u_glyphAtlas");
  if (uGlyphAtlas) gl.uniform1i(uGlyphAtlas, 0);

  return {
    gl,
    program,
    vertShader,
    fragShader,
    vbo,
    vao,
    glyphTex,
    uResolution: gl.getUniformLocation(program, "u_resolution"),
    uCellPx: gl.getUniformLocation(program, "u_cellPx"),
    uTime: gl.getUniformLocation(program, "u_time"),
    uScroll: gl.getUniformLocation(program, "u_scroll"),
    uPointer: gl.getUniformLocation(program, "u_pointer"),
    uPointerStrength: gl.getUniformLocation(program, "u_pointerStrength"),
    uIsLight: gl.getUniformLocation(program, "u_isLight"),
    uIsNarrow: gl.getUniformLocation(program, "u_isNarrow"),
    uGlowDim: gl.getUniformLocation(program, "u_glowDim"),
    uAsciiDim: gl.getUniformLocation(program, "u_asciiDim"),
    uGlyphAtlas,
  };
}

function disposeWebGl2(state: GlState | null) {
  if (!state) return;
  const { gl, program, vertShader, fragShader, vbo, vao, glyphTex } = state;
  try {
    if (glyphTex) gl.deleteTexture(glyphTex);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (vao) {
      gl.bindVertexArray(null);
      gl.deleteVertexArray(vao);
    }
    gl.useProgram(null);
    gl.deleteBuffer(vbo);
    gl.deleteShader(vertShader);
    gl.deleteShader(fragShader);
    gl.deleteProgram(program);
  } catch {}
}

export function GlobalAsciiAurora() {
  const { theme } = useTheme();
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawThemeRef = useRef<((isLight: boolean) => void) | null>(null);

  useLayoutEffect(() => {
    redrawThemeRef.current?.(theme === "light");
  }, [theme]);

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;

    const glState = initWebGl2(glCanvas);
    const fallback2dCtx = glState ? null : glCanvas.getContext("2d", { alpha: true });
    let glLost = false;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;
    let isLight = document.documentElement.dataset.theme === "light";

    let width = 0;
    let height = 0;
    let glDpr = 1;
    let cellPxW = 12;
    let cellPxH = 15;
    let tierAtlas2d: HTMLCanvasElement | null = null;
    let glowBuf: HTMLCanvasElement | null = null;
    let glowBufCtx: CanvasRenderingContext2D | null = null;
    let gridCols = 0;
    let gridRows = 0;
    let jitterGrid: Float32Array | null = null;
    let colUvX: Float32Array | null = null;
    let colSpine1: Float32Array | null = null;
    let colSpine2: Float32Array | null = null;
    let colWiden: Float32Array | null = null;
    let downloadTopCache = Infinity;
    let scrollUnits = 0;
    let glowDim = 1;
    let asciiDim = 1;
    let wasHidden = false;

    let ptrTargetX = 0.55;
    let ptrTargetY = 0.35;
    let ptrCurX = 0.55;
    let ptrCurY = 0.35;
    let ptrActive = false;
    let ptrStrength = 0;

    let rafId = 0;
    let lastFrameTime = performance.now();
    let lastDrawTime = 0;
    let lastScrollEventTs = -1e9;
    let disposed = false;

    function rebuildFallback2dGrid(canvasW: number, canvasH: number, cPxW: number, cPxH: number) {
      gridCols = Math.ceil(canvasW / cPxW);
      gridRows = Math.ceil(canvasH / cPxH);
      jitterGrid = new Float32Array(gridCols * gridRows);
      colUvX = new Float32Array(gridCols);
      colSpine1 = new Float32Array(gridCols);
      colSpine2 = new Float32Array(gridCols);
      colWiden = new Float32Array(gridCols);

      const gw = Math.max(160, Math.round(canvasW / 6));
      const gh = Math.max(90, Math.round(canvasH / 6));
      if (!glowBuf) {
        glowBuf = document.createElement("canvas");
      }
      if (glowBuf.width !== gw || glowBuf.height !== gh) {
        glowBuf.width = gw;
        glowBuf.height = gh;
      }
      glowBufCtx = glowBuf.getContext("2d", { alpha: true });

      const invW = 1 / Math.max(1, canvasW);
      for (let col = 0; col < gridCols; col++) {
        const uvx = (col + 0.5) * cPxW * invW;
        colUvX[col] = uvx;
        colWiden[col] = 0.88 + 0.48 * Math.sin(uvx * 3.14159);
      }
      for (let row = 0; row < gridRows; row++) {
        const rowOff = row * gridCols;
        const rowTerm = row * 311.7;
        for (let col = 0; col < gridCols; col++) {
          const raw = Math.sin(col * 127.1 + rowTerm) * 43758.5453;
          jitterGrid[rowOff + col] = raw - Math.floor(raw);
        }
      }
    }

    function rebuildFallback2dAtlas() {
      if (!fallback2dCtx || cellPxW <= 0 || cellPxH <= 0) return;
      tierAtlas2d = buildTieredGlyphAtlas2d(cellPxW, cellPxH, glDpr, width < 640, isLight);
    }

    function measureDownloadTop() {
      const dl = document.getElementById("download");
      downloadTopCache = dl ? dl.getBoundingClientRect().top + window.scrollY : Infinity;
    }

    function updateScroll() {
      const vh = Math.max(1, height || window.innerHeight);
      const sy = window.scrollY;
      scrollUnits = sy / vh;

      // Smoothly dim the background after scrolling past the hero/landing page
      // while keeping the crisp ASCII texture alive & readable (glow 1.0 -> 0.50, ASCII 1.0 -> 0.58)
      const pastHeroRaw = Math.max(0, Math.min(1, (scrollUnits - 0.38) / 0.82));
      const pastHeroEase = pastHeroRaw * pastHeroRaw * (3 - 2 * pastHeroRaw);
      const heroGlow = 1.0 - pastHeroEase * 0.5;
      const heroAscii = 1.0 - pastHeroEase * 0.42;

      // Smoothly yield the stage to the rising high-res Bayer planet at #download
      let horizonFade = 1;
      if (Number.isFinite(downloadTopCache)) {
        const top = downloadTopCache - sy;
        const ratio = Math.max(0, Math.min(1, (top - vh * 0.12) / (vh * 0.58)));
        horizonFade = ratio * ratio * (3 - 2 * ratio);
      }

      glowDim = heroGlow * horizonFade;
      asciiDim = heroAscii * horizonFade;
    }

    function drawFrame(now: number, force = false) {
      if (width <= 0 || height <= 0) return;

      if (glowDim <= 0.004 && asciiDim <= 0.004) {
        if (!wasHidden) {
          wasHidden = true;
          if (glState && !glLost) {
            glState.gl.clear(glState.gl.COLOR_BUFFER_BIT);
          } else if (fallback2dCtx) {
            fallback2dCtx.setTransform(1, 0, 0, 1, 0, 0);
            fallback2dCtx.clearRect(0, 0, glCanvas!.width, glCanvas!.height);
          }
        }
        return;
      }
      wasHidden = false;

      const isNarrow = width < 640;

      if (glState && !glLost) {
        const { gl } = glState;
        const t = reduced ? 4.2 : now * 0.001;

        gl.useProgram(glState.program);
        if (glState.vao) gl.bindVertexArray(glState.vao);
        gl.activeTexture(gl.TEXTURE0);
        if (glState.glyphTex) gl.bindTexture(gl.TEXTURE_2D, glState.glyphTex);
        gl.uniform2f(glState.uResolution, glCanvas!.width, glCanvas!.height);
        gl.uniform2f(glState.uCellPx, cellPxW, cellPxH);
        gl.uniform1f(glState.uTime, t);
        gl.uniform1f(glState.uScroll, scrollUnits);
        gl.uniform2f(glState.uPointer, ptrCurX, ptrCurY);
        gl.uniform1f(glState.uPointerStrength, reduced ? 0 : ptrStrength);
        gl.uniform1f(glState.uIsLight, isLight ? 1.0 : 0.0);
        gl.uniform1f(glState.uIsNarrow, isNarrow ? 1.0 : 0.0);
        gl.uniform1f(glState.uGlowDim, glowDim);
        gl.uniform1f(glState.uAsciiDim, asciiDim);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (force) gl.flush();
        return;
      }

      if (fallback2dCtx) {
        const canvasW = glCanvas!.width;
        const canvasH = glCanvas!.height;
        const t = reduced ? 4.2 : now * 0.001;
        const tFlow = t * 0.068;
        const sc = scrollUnits * 1.45;
        const slope = Math.cos(sc * 1.25) * (isNarrow ? 0.34 : 0.42);
        const yCenter = 0.44 + 0.1 * Math.sin(sc * 0.95);
        const effPtrStrength = reduced ? 0 : ptrStrength;

        fallback2dCtx.setTransform(1, 0, 0, 1, 0, 0);
        fallback2dCtx.globalAlpha = 1;
        fallback2dCtx.clearRect(0, 0, canvasW, canvasH);

        // 1. Layered soft multi-lobe silk aurora ribbons rendered into a 1/6-scale offscreen glow buffer
        // (~36x-144x fewer gradient pixels on main thread) then blitted smoothly once onto fallback2dCtx.
        if (glowDim > 0.004 && glowBuf && glowBufCtx) {
          const gw = glowBuf.width;
          const gh = glowBuf.height;
          glowBufCtx.setTransform(1, 0, 0, 1, 0, 0);
          glowBufCtx.globalAlpha = 1;
          glowBufCtx.clearRect(0, 0, gw, gh);

          const spineAt = (u: number) =>
            yCenter + slope * (u - 0.5) - 0.09 * Math.sin(u * 4.4 + sc * 1.65 - 0.3);
          const spine2At = (u: number) =>
            0.58 - slope * 0.65 * (u - 0.5) + 0.11 * Math.cos(u * 3.6 - sc * 1.3 + 0.7);
          const du = 0.02;
          const spineAngle = (u: number) =>
            Math.atan2((spineAt(u + du) - spineAt(u - du)) * gh, 2 * du * gw);
          const spine2Angle = (u: number) =>
            Math.atan2((spine2At(u + du) - spine2At(u - du)) * gh, 2 * du * gw);

          const baseRgb = isLight ? "138, 173, 238" : "21, 37, 83";
          const cobaltRgb = isLight ? "60, 106, 205" : "46, 93, 200";
          const lavRgb = isLight ? "135, 125, 204" : "158, 139, 222";
          const glacierRgb = isLight ? "105, 159, 238" : "131, 204, 252";
          const narrowScale = isNarrow ? 0.84 : 1;

          // Deep Indigo / Mist base drapery along primary spine
          for (let i = 0; i < 3; i++) {
            const u = 0.18 + i * 0.32 + 0.03 * Math.sin(tFlow * 1.7 + i * 2.1);
            const widen = 0.86 + 0.52 * Math.sin(u * 3.14159) + 0.22 * u;
            const yOff = 0.045 * widen + 0.025 * Math.cos(tFlow * 1.3 + i * 1.9);
            drawAuroraLobe2d(
              glowBufCtx,
              u * gw,
              (spineAt(u) + yOff) * gh,
              gw * 0.42,
              gh * 0.28 * widen * narrowScale,
              spineAngle(u),
              baseRgb,
              (isLight ? 0.11 : 0.25) * glowDim
            );
          }

          // Counter-weaving Lavender / Lilac secondary fold along spine2
          for (let i = 0; i < 3; i++) {
            const u = 0.16 + i * 0.34 - 0.03 * Math.cos(tFlow * 1.5 + i * 2.3);
            const yDrift = 0.022 * Math.sin(tFlow * 1.9 - i * 1.7);
            drawAuroraLobe2d(
              glowBufCtx,
              u * gw,
              (spine2At(u) + yDrift) * gh,
              gw * 0.36,
              gh * 0.185 * narrowScale,
              spine2Angle(u),
              lavRgb,
              (isLight ? 0.1 : 0.21) * glowDim
            );
          }

          // Luminous Cobalt silk curtain along primary spine
          for (let i = 0; i < 4; i++) {
            const u = 0.12 + i * 0.255 + 0.025 * Math.cos(tFlow * 2.1 + i * 1.6);
            const widen = 0.86 + 0.52 * Math.sin(u * 3.14159) + 0.22 * u;
            const yDrift = 0.018 * Math.sin(u * 5.2 + tFlow * 2.4);
            drawAuroraLobe2d(
              glowBufCtx,
              u * gw,
              (spineAt(u) + yDrift) * gh,
              gw * 0.32,
              gh * 0.185 * widen * narrowScale,
              spineAngle(u),
              cobaltRgb,
              (isLight ? 0.12 : 0.26) * glowDim
            );
          }

          // Bright Glacier ridge crest hugging primary spine
          for (let i = 0; i < 3; i++) {
            const u = 0.24 + i * 0.26 + 0.025 * Math.sin(tFlow * 2.3 - i * 1.8);
            const yDrift = 0.012 * Math.cos(u * 6.0 - tFlow * 2.0);
            drawAuroraLobe2d(
              glowBufCtx,
              u * gw,
              (spineAt(u) + yDrift) * gh,
              gw * 0.26,
              gh * 0.085 * (0.9 + 0.35 * u) * narrowScale,
              spineAngle(u),
              glacierRgb,
              (isLight ? 0.095 : 0.22) * glowDim
            );
          }

          // Soft pointer wake bloom
          if (effPtrStrength > 0.01) {
            const ptrR = Math.min(gw, gh) * 0.32;
            drawAuroraLobe2d(
              glowBufCtx,
              ptrCurX * gw,
              ptrCurY * gh,
              ptrR,
              ptrR,
              0,
              glacierRgb,
              (isLight ? 0.075 : 0.15) * effPtrStrength * glowDim
            );
          }

          fallback2dCtx.imageSmoothingEnabled = true;
          fallback2dCtx.drawImage(glowBuf, 0, 0, canvasW, canvasH);
        }

        // 2. Exact shader ASCII field blitted 1:1 from pre-baked 4-tier glyph atlas (with row-band culling)
        if (
          asciiDim > 0.004 &&
          tierAtlas2d &&
          jitterGrid &&
          colUvX &&
          colSpine1 &&
          colSpine2 &&
          colWiden &&
          gridCols > 0 &&
          gridRows > 0
        ) {
          const invH = 1 / Math.max(1, canvasH);
          const aspect = canvasW * invH;
          const tAsc = t * 0.42;
          const hasPtr = effPtrStrength > 0.001;

          let minSpine1 = Infinity;
          let maxSpine1 = -Infinity;
          let minSpine2 = Infinity;
          let maxSpine2 = -Infinity;
          for (let col = 0; col < gridCols; col++) {
            const uvx = colUvX[col];
            const dx = uvx - 0.5;
            const s1 = yCenter + slope * dx - 0.09 * Math.sin(uvx * 4.4 + sc * 1.65 - 0.3);
            const s2 = 0.58 - slope * 0.65 * dx + 0.11 * Math.cos(uvx * 3.6 - sc * 1.3 + 0.7);
            colSpine1[col] = s1;
            colSpine2[col] = s2;
            if (s1 < minSpine1) minSpine1 = s1;
            if (s1 > maxSpine1) maxSpine1 = s1;
            if (s2 < minSpine2) minSpine2 = s2;
            if (s2 > maxSpine2) maxSpine2 = s2;
          }

          fallback2dCtx.imageSmoothingEnabled = false;
          fallback2dCtx.globalAlpha = asciiDim;

          const invTwoCoreSig2 = 1 / (2 * 0.03 * 0.03);
          const invTwoBody2Sig2 = 1 / (2 * 0.095 * 0.095);

          for (let row = 0; row < gridRows; row++) {
            const cUvY = (row + 0.5) * cellPxH * invH;
            const distBand1 =
              cUvY < minSpine1 ? minSpine1 - cUvY : cUvY > maxSpine1 ? cUvY - maxSpine1 : 0;
            const distBand2 =
              cUvY < minSpine2 ? minSpine2 - cUvY : cUvY > maxSpine2 ? cUvY - maxSpine2 : 0;
            const ptrNear = hasPtr && Math.abs(cUvY - ptrCurY) <= 0.32;
            if (distBand1 > 0.36 && distBand2 > 0.3 && !ptrNear) continue;

            const nyPhase = cUvY * 3.8 + sc * 0.9;
            const dstY = row * cellPxH;
            const rowOff = row * gridCols;
            const ptrDy = cUvY - ptrCurY;
            const ptrDy2 = ptrDy * ptrDy;

            for (let col = 0; col < gridCols; col++) {
              const cUvX = colUvX[col];
              const cWarp =
                0.032 * Math.sin(cUvX * 5.6 + nyPhase - tAsc * 0.9) +
                0.016 * Math.cos(cUvX * 10.2 - cUvY * 4.8 + tAsc * 0.65);
              const cd1 = cUvY - colSpine1[col] + cWarp;
              const cSig1 = (cd1 < 0 ? 0.072 : 0.145) * colWiden[col];
              const cd1Sq = cd1 * cd1;
              const cBody1 = Math.exp(-cd1Sq / (2 * cSig1 * cSig1));
              const cCore1 = Math.exp(-cd1Sq * invTwoCoreSig2);

              const cd2 = cUvY - colSpine2[col] + 0.025 * Math.cos(cUvX * 6.4 - nyPhase + tAsc * 0.7);
              const cBody2 = Math.exp(-(cd2 * cd2) * invTwoBody2Sig2) * 0.64;

              const cSwell =
                0.72 +
                0.28 *
                  Math.sin(
                    cUvX * 6.6 +
                      cUvY * 3.4 -
                      tAsc * 1.15 +
                      Math.sin(cUvX * 12.4 - cUvY * 8.2 - tAsc * 0.6) * 0.75
                  );
              const cClusterRaw =
                0.7 +
                0.22 *
                  Math.sin(cUvX * 10.8 + cUvY * 5.2 + sc * 0.8) *
                  Math.cos(cUvX * 6.2 - cUvY * 7.8) +
                0.08 * Math.cos(cUvX * 17.4 - cUvY * 12.2);
              const cCluster = cClusterRaw > 0.12 ? cClusterRaw : 0.12;

              let lum = (cCore1 * 0.52 + cBody1 * 0.5 + cBody2 * 0.4) * cSwell * cCluster;

              if (hasPtr) {
                const ptrDx = (cUvX - ptrCurX) * aspect;
                lum += Math.exp(-(ptrDx * ptrDx + ptrDy2) * 18.0) * 0.24 * effPtrStrength;
              }

              const jitter = jitterGrid[rowOff + col];
              const threshold = 0.118 + jitter * 0.135;

              if (lum > threshold) {
                const normRaw = (lum - 0.118) / 0.86;
                const norm = normRaw < 0 ? 0 : normRaw > 0.999 ? 0.999 : normRaw;
                const waveShift =
                  (jitter - 0.5) * 2.4 + Math.sin(cUvX * 23.0 + cUvY * 17.0 - tAsc * 2.4) * 1.1;
                let gIdx = Math.floor(norm * 19.0 + waveShift + 0.5);
                if (gIdx < 0) gIdx = 0;
                else if (gIdx > 19) gIdx = 19;

                const tier = Math.floor(norm * 4.0);
                fallback2dCtx.drawImage(
                  tierAtlas2d,
                  gIdx * cellPxW,
                  tier * cellPxH,
                  cellPxW,
                  cellPxH,
                  col * cellPxW,
                  dstY,
                  cellPxW,
                  cellPxH
                );
              }
            }
          }

          fallback2dCtx.globalAlpha = 1;
        }
      }
    }

    function resize() {
      const nextW = Math.max(1, window.innerWidth);
      const nextH = Math.max(1, window.innerHeight);
      // Native Retina DPR (up to 2x) for WebGL2; cap 2D canvas fallback at 1x DPR for 4x fewer pixels
      const nextDpr = glState ? Math.min(2, window.devicePixelRatio || 1) : 1;
      const isNarrow = nextW < 640;
      const nextCellPxW = Math.max(8, Math.round((isNarrow ? 11 : 12) * nextDpr));
      const nextCellPxH = Math.max(10, Math.round((isNarrow ? 14 : 15) * nextDpr));

      measureDownloadTop();

      if (
        Math.abs(nextW - width) <= 1 &&
        Math.abs(nextH - height) <= 1 &&
        nextDpr === glDpr &&
        nextCellPxW === cellPxW &&
        nextCellPxH === cellPxH
      ) {
        updateScroll();
        return;
      }

      width = nextW;
      height = nextH;
      glDpr = nextDpr;
      cellPxW = nextCellPxW;
      cellPxH = nextCellPxH;

      glCanvas!.width = Math.max(1, Math.round(width * glDpr));
      glCanvas!.height = Math.max(1, Math.round(height * glDpr));
      if (glState && !glLost) {
        glState.gl.viewport(0, 0, glCanvas!.width, glCanvas!.height);
        uploadGlyphAtlas(glState.gl, glState.glyphTex, cellPxW, cellPxH, glDpr, isNarrow);
      } else if (fallback2dCtx) {
        rebuildFallback2dGrid(glCanvas!.width, glCanvas!.height, cellPxW, cellPxH);
        rebuildFallback2dAtlas();
      }

      updateScroll();
      lastDrawTime = performance.now();
      drawFrame(lastDrawTime, true);
    }

    function tick(now: number) {
      if (document.hidden || reduced || disposed) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
      lastFrameTime = now;

      const posEase = 1 - Math.exp(-dt * 5.2);
      const strengthEase = 1 - Math.exp(-dt * (ptrActive ? 4.4 : 2.5));
      ptrCurX += (ptrTargetX - ptrCurX) * posEase;
      ptrCurY += (ptrTargetY - ptrCurY) * posEase;
      ptrStrength += ((ptrActive ? 1 : 0) - ptrStrength) * strengthEase;
      if (!ptrActive && ptrStrength < 0.001) ptrStrength = 0;

      // Smooth 30 FPS for WebGL2 (single GPU pass) and ~10.5 FPS for 2D canvas fallback (deferring during scroll bursts)
      const isGlActive = Boolean(glState && !glLost);
      const frameInterval = isGlActive ? 32 : 95;
      if (now - lastDrawTime >= frameInterval) {
        if (!isGlActive && now - lastScrollEventTs < 140) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        lastDrawTime = now;
        updateScroll();
        drawFrame(now, false);
      }

      rafId = requestAnimationFrame(tick);
    }

    function maybeStart() {
      if (!document.hidden && !reduced && !disposed) {
        if (!rafId) {
          lastFrameTime = performance.now();
          rafId = requestAnimationFrame(tick);
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    redrawThemeRef.current = (nextLight: boolean) => {
      if (isLight === nextLight) return;
      isLight = nextLight;
      rebuildFallback2dAtlas();
      updateScroll();
      drawFrame(performance.now(), true);
    };

    const themeObserver = new MutationObserver(() => {
      const nextLight = document.documentElement.dataset.theme === "light";
      if (nextLight !== isLight) {
        isLight = nextLight;
        rebuildFallback2dAtlas();
        updateScroll();
        drawFrame(performance.now(), true);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const onScroll = () => {
      lastScrollEventTs = performance.now();
      updateScroll();
      if (reduced) {
        drawFrame(lastScrollEventTs, true);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduced || width <= 0 || height <= 0) return;
      ptrTargetX = Math.max(0, Math.min(1, e.clientX / width));
      ptrTargetY = Math.max(0, Math.min(1, e.clientY / height));
      ptrActive = true;
    };
    const onPointerLeave = () => {
      ptrActive = false;
    };

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 90);
    };

    let roTimer = 0;
    const bodyRo =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            window.clearTimeout(roTimer);
            roTimer = window.setTimeout(() => {
              measureDownloadTop();
              updateScroll();
            }, 150);
          })
        : null;
    if (document.body) bodyRo?.observe(document.body);
    const settleTimer = window.setTimeout(() => {
      measureDownloadTop();
      updateScroll();
    }, 600);

    const onVis = () => maybeStart();
    const onMotion = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        drawFrame(performance.now(), true);
      } else {
        maybeStart();
      }
    };

    const onGlLost = (e: Event) => {
      e.preventDefault();
      glLost = true;
    };
    const onGlRestored = () => {
      glLost = false;
      if (glState) {
        uploadGlyphAtlas(glState.gl, glState.glyphTex, cellPxW, cellPxH, glDpr, width < 640);
      }
      drawFrame(performance.now(), true);
    };

    resize();
    maybeStart();

    const fontReady = document.fonts?.ready;
    if (fontReady) {
      void fontReady.then(() => {
        if (disposed) return;
        if (glState && !glLost) {
          uploadGlyphAtlas(glState.gl, glState.glyphTex, cellPxW, cellPxH, glDpr, width < 640);
          drawFrame(performance.now(), true);
        } else if (fallback2dCtx) {
          rebuildFallback2dAtlas();
          drawFrame(performance.now(), true);
        }
      });
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    mq.addEventListener?.("change", onMotion);
    glCanvas.addEventListener("webglcontextlost", onGlLost);
    glCanvas.addEventListener("webglcontextrestored", onGlRestored);

    return () => {
      disposed = true;
      redrawThemeRef.current = null;
      window.clearTimeout(resizeTimer);
      window.clearTimeout(roTimer);
      window.clearTimeout(settleTimer);
      bodyRo?.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      themeObserver.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVis);
      mq.removeEventListener?.("change", onMotion);
      glCanvas.removeEventListener("webglcontextlost", onGlLost);
      glCanvas.removeEventListener("webglcontextrestored", onGlRestored);
      disposeWebGl2(glState);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      data-global-aurora="true"
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
    >
      <canvas
        ref={glCanvasRef}
        className="block h-full w-full"
        style={{ imageRendering: "auto" }}
      />
    </div>
  );
}
