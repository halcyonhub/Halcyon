import { useEffect, useLayoutEffect, useRef } from "react";
import { useTheme } from "../lib/theme";

/**
 * Dual-Layer GPU WebGL2 Aurora Shader + Subtle Monospace ASCII Aurora Field:
 * - Layer 1 (bottom canvas): Full-bleed WebGL2 domain-warped FBM celestial aurora ribbon
 *   sweeping diagonally upper-left -> down-right with organic micro film grain (masked strictly
 *   inside the lit aurora ribbon so dark sky stays velvet-clean) and damped pointer light wake.
 *   Automatically falls back to smooth feathered 2D radial aurora lobes when WebGL2 is unavailable.
 * - Layer 2 (top canvas): Delicate, sparse monospace ASCII density field (`· . : / + = *`)
 *   rendered via a pre-baked Retina glyph sprite atlas at ~24 FPS with stochastic edge feathering,
 *   pointer proximity glint, and Gaussian reading-cone attenuation behind the asymmetric hero copy.
 * - Lifecycle: IntersectionObserver off-screen pause, visibilitychange pause, static single frame
 *   under prefers-reduced-motion, synchronous Light/Dark View Transition repaint via useTheme() +
 *   useLayoutEffect (with MutationObserver backup), and full WebGL resource disposal on unmount.
 */

const GLYPHS = ["·", ".", ":", "/", "+", "=", "*"] as const;

// 4 restrained tonal tiers per theme (outer mist -> mid veil -> inner glow -> crest glint)
const DARK_TIERS = [
  "rgba(108, 144, 206, 0.16)",
  "rgba(136, 182, 238, 0.25)",
  "rgba(170, 214, 248, 0.36)",
  "rgba(220, 240, 255, 0.54)",
] as const;

const LIGHT_TIERS = [
  "rgba(58, 88, 148, 0.14)",
  "rgba(44, 74, 138, 0.22)",
  "rgba(34, 64, 130, 0.31)",
  "rgba(24, 52, 114, 0.42)",
] as const;

const VERT_SHADER_SRC = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SHADER_SRC = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_pointer;
uniform float u_pointerStrength;
uniform float u_isLight;
uniform float u_isNarrow;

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

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.52;
  for (int i = 0; i < 4; i++) {
    value += amp * vnoise(p);
    p = FBM_ROT * p * 2.03 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec2 uv = vec2(gl_FragCoord.x / max(u_resolution.x, 1.0), 1.0 - gl_FragCoord.y / max(u_resolution.y, 1.0));
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  float t = u_time * 0.062;

  // Two-stage domain-warped FBM for calm, silky celestial aurora curtains
  vec2 flowP = vec2(uv.x * 2.1, uv.y * 1.48);
  vec2 q = vec2(
    fbm(flowP + vec2(t * 0.42, -t * 0.21)),
    fbm(flowP + vec2(5.2 - t * 0.30, 1.3 + t * 0.17))
  );

  // Smooth damped pointer-reactive light wake
  vec2 dPtr = (uv - u_pointer) * vec2(aspect, 1.0);
  float ptrDist2 = dot(dPtr, dPtr);
  float ptrWake = exp(-ptrDist2 * 6.8) * u_pointerStrength;
  vec2 ptrShift = dPtr * ptrWake * 0.16;

  vec2 r = vec2(
    fbm(flowP + 2.30 * q + vec2(1.7 + t * 0.26, 9.2 - t * 0.15) - ptrShift),
    fbm(flowP + 2.30 * q + vec2(8.3 - t * 0.18, 2.8 + t * 0.22) + ptrShift * 0.65)
  );
  float silk = fbm(flowP + 1.85 * r + vec2(t * 0.14, -t * 0.09));

  // Diagonal S-curved aurora spine sweeping upper-left -> widening down-right behind showcase
  float spine = mix(
    0.16 + 0.44 * uv.x - 0.075 * sin(uv.x * 4.55 - 0.28),
    0.13 + 0.39 * uv.x - 0.055 * sin(uv.x * 4.40 - 0.20),
    u_isNarrow
  );

  float warpOffset = (r.x - 0.5) * 0.145 + (q.y - 0.5) * 0.078 + (silk - 0.5) * 0.048;
  float d = uv.y - spine + warpOffset;

  float widen = 0.76 + 0.78 * uv.x;
  float sigmaUp = mix(0.088, 0.072, u_isNarrow) * widen;
  float sigmaDown = mix(0.215, 0.168, u_isNarrow) * widen;
  float sigma = d < 0.0 ? sigmaUp : sigmaDown;
  float ribbonBody = exp(-(d * d) / (2.0 * sigma * sigma));

  float coreSigma = mix(0.036, 0.029, u_isNarrow) * (0.85 + 0.48 * uv.x);
  float ridgeCore = exp(-(d * d) / (2.0 * coreSigma * coreSigma));

  // Secondary trailing aurora veil fold
  float d2 = d - mix(0.096, 0.074, u_isNarrow) * widen + (q.x - 0.5) * 0.058;
  float foldSigma = mix(0.118, 0.090, u_isNarrow) * widen;
  float secondaryFold = exp(-(d2 * d2) / (2.0 * foldSigma * foldSigma)) * 0.58;

  // Soft vertical and lateral atmospheric bounds so edges dissolve cleanly to transparent
  float topFade = smoothstep(0.0, 0.14, uv.y) * 0.72 + 0.28;
  float bottomFade = smoothstep(0.98, 0.60, uv.y);
  float sideFade = smoothstep(-0.04, 0.10, uv.x) * smoothstep(1.04, 0.90, uv.x);
  float env = topFade * bottomFade * (0.52 + 0.48 * sideFade);

  float bodyDensity = ribbonBody * (0.52 + 0.64 * silk) * env;
  float foldDensity = secondaryFold * (0.42 + 0.58 * r.y) * env;
  float crestDensity = ridgeCore * (0.46 + 0.74 * smoothstep(0.26, 0.82, silk)) * env;

  float ptrBoost = ptrWake * (0.26 + 0.74 * clamp(ribbonBody + secondaryFold + 0.22, 0.0, 1.0)) * bottomFade;

  // Restrained Dark Observatory palette (midnight indigo -> cobalt #2852B8 -> glacier #7CC4F8 + lavender #9B85D6 whisper)
  vec3 darkIndigo = vec3(0.075, 0.125, 0.275);
  vec3 darkCobalt = vec3(0.157, 0.322, 0.722);
  vec3 darkGlacier = vec3(0.486, 0.769, 0.973);
  vec3 darkLavender = vec3(0.608, 0.522, 0.839);

  float darkLavMix = clamp(foldDensity * 0.85 * smoothstep(0.25, 0.88, uv.x) * (0.45 + 0.55 * r.y), 0.0, 0.52);
  float darkCrestMix = clamp(crestDensity * 0.85 + ptrBoost * 0.55, 0.0, 1.0);
  vec3 darkColor = mix(darkIndigo, darkCobalt, smoothstep(0.05, 0.72, bodyDensity + foldDensity * 0.45));
  darkColor = mix(darkColor, darkLavender, darkLavMix);
  darkColor = mix(darkColor, darkGlacier, darkCrestMix * 0.78);
  float darkAlpha = clamp(bodyDensity * 0.34 + foldDensity * 0.22 + crestDensity * 0.26 + ptrBoost * 0.16, 0.0, 0.58);

  // Restrained Light Daylight Paper palette (soft periwinkle / blueprint mist on #f5f7fb alabaster)
  vec3 lightMist = vec3(0.560, 0.690, 0.920);
  vec3 lightCobalt = vec3(0.255, 0.424, 0.784);
  vec3 lightGlacier = vec3(0.440, 0.640, 0.925);
  vec3 lightLilac = vec3(0.545, 0.506, 0.785);

  float lightLavMix = clamp(foldDensity * 0.78 * smoothstep(0.25, 0.88, uv.x), 0.0, 0.45);
  float lightCrestMix = clamp(crestDensity * 0.72 + ptrBoost * 0.45, 0.0, 1.0);
  vec3 lightColor = mix(lightMist, lightCobalt, smoothstep(0.08, 0.78, bodyDensity + crestDensity * 0.4));
  lightColor = mix(lightColor, lightLilac, lightLavMix);
  lightColor = mix(lightColor, lightGlacier, lightCrestMix * 0.55);
  float lightAlpha = clamp(bodyDensity * 0.16 + foldDensity * 0.11 + crestDensity * 0.12 + ptrBoost * 0.09, 0.0, 0.28);

  vec3 color = mix(darkColor, lightColor, u_isLight);
  float alpha = mix(darkAlpha, lightAlpha, u_isLight);

  // Subtle organic animated micro film grain (~0.025 amplitude), strictly inside the lit aurora ribbon
  float grainTick = floor(u_time * 14.0);
  vec2 grainPos = gl_FragCoord.xy + vec2(grainTick * 37.17, grainTick * 19.43);
  float grain = (hash21(grainPos) * 0.65 + hash21(grainPos * 0.5 + vec2(11.3, 27.9)) * 0.35) - 0.5;
  float grainMask = smoothstep(0.025, 0.18, alpha);
  float grainStrength = mix(0.025, 0.017, u_isLight);
  color = clamp(color + grain * (grainStrength * 1.8) * grainMask, 0.0, 1.0);
  alpha = clamp(alpha + grain * grainStrength * grainMask, 0.0, 0.65);

  // Output premultiplied RGBA matching premultipliedAlpha: true
  fragColor = vec4(color * alpha, alpha);
}
`;

interface GlyphAtlas {
  canvas: HTMLCanvasElement;
  cellW: number;
  cellH: number;
  dpr: number;
}

interface GlState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vertShader: WebGLShader;
  fragShader: WebGLShader;
  vbo: WebGLBuffer;
  vao: WebGLVertexArrayObject | null;
  uResolution: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uPointer: WebGLUniformLocation | null;
  uPointerStrength: WebGLUniformLocation | null;
  uIsLight: WebGLUniformLocation | null;
  uIsNarrow: WebGLUniformLocation | null;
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

function initWebGl2(canvas: HTMLCanvasElement): GlState | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "low-power",
      preserveDrawingBuffer: true,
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

  gl.useProgram(program);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);

  return {
    gl,
    program,
    vertShader,
    fragShader,
    vbo,
    vao,
    uResolution: gl.getUniformLocation(program, "u_resolution"),
    uTime: gl.getUniformLocation(program, "u_time"),
    uPointer: gl.getUniformLocation(program, "u_pointer"),
    uPointerStrength: gl.getUniformLocation(program, "u_pointerStrength"),
    uIsLight: gl.getUniformLocation(program, "u_isLight"),
    uIsNarrow: gl.getUniformLocation(program, "u_isNarrow"),
  };
}

function disposeWebGl2(state: GlState | null) {
  if (!state) return;
  const { gl, program, vertShader, fragShader, vbo, vao } = state;
  try {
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
  } catch {
    // Context already lost
  }
}

function buildGlyphAtlas(isLight: boolean, cellW: number, cellH: number, dpr: number): GlyphAtlas {
  const tiers = isLight ? LIGHT_TIERS : DARK_TIERS;
  const atlas = document.createElement("canvas");
  atlas.width = Math.max(1, Math.ceil(GLYPHS.length * cellW * dpr));
  atlas.height = Math.max(1, Math.ceil(tiers.length * cellH * dpr));

  const actx = atlas.getContext("2d", { alpha: true });
  if (actx) {
    actx.setTransform(dpr, 0, 0, dpr, 0, 0);
    actx.textAlign = "center";
    actx.textBaseline = "middle";
    const fontSize = cellW <= 11 ? 9.5 : 10.5;
    actx.font = `500 ${fontSize}px "IBM Plex Mono", "Cascadia Mono", ui-monospace, monospace`;

    for (let t = 0; t < tiers.length; t++) {
      actx.fillStyle = tiers[t];
      for (let g = 0; g < GLYPHS.length; g++) {
        actx.fillText(GLYPHS[g], g * cellW + cellW * 0.5, t * cellH + cellH * 0.52);
      }
    }
  }

  return { canvas: atlas, cellW, cellH, dpr };
}

function drawFallbackAurora2d(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  isLight: boolean,
  isNarrow: boolean,
  ptrX: number,
  ptrY: number,
  ptrStrength: number
) {
  ctx.clearRect(0, 0, width, height);
  const edgeClear = isLight ? "rgba(245, 247, 251, 0)" : "rgba(9, 11, 16, 0)";
  const midFade = isLight ? "rgba(66, 108, 200, 0.025)" : "rgba(40, 82, 184, 0.045)";

  const lobes = isNarrow
    ? [
        { x: 0.16, y: 0.16, rx: 0.58, ry: 0.24, dark: "rgba(40, 82, 184, 0.20)", light: "rgba(66, 108, 200, 0.085)" },
        { x: 0.54, y: 0.34, rx: 0.64, ry: 0.27, dark: "rgba(124, 196, 248, 0.14)", light: "rgba(112, 158, 224, 0.075)" },
        { x: 0.80, y: 0.56, rx: 0.66, ry: 0.32, dark: "rgba(155, 133, 214, 0.11)", light: "rgba(138, 128, 200, 0.065)" },
      ]
    : [
        { x: 0.14, y: 0.18, rx: 0.36, ry: 0.26, dark: "rgba(40, 82, 184, 0.22)", light: "rgba(66, 108, 200, 0.085)" },
        { x: 0.46, y: 0.32, rx: 0.42, ry: 0.25, dark: "rgba(124, 196, 248, 0.15)", light: "rgba(112, 158, 224, 0.075)" },
        { x: 0.74, y: 0.52, rx: 0.44, ry: 0.32, dark: "rgba(155, 133, 214, 0.12)", light: "rgba(138, 128, 200, 0.065)" },
        { x: 0.88, y: 0.68, rx: 0.36, ry: 0.28, dark: "rgba(74, 140, 220, 0.14)", light: "rgba(66, 108, 200, 0.07)" },
      ];

  for (const lobe of lobes) {
    const cx = lobe.x * width;
    const cy = lobe.y * height;
    const r = Math.max(lobe.rx * width, lobe.ry * height);
    const scaleY = (lobe.ry * height) / Math.max(1, r);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, scaleY);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, isLight ? lobe.light : lobe.dark);
    grad.addColorStop(0.55, midFade);
    grad.addColorStop(1, edgeClear);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (ptrStrength > 0.01) {
    const px = ptrX * width;
    const py = ptrY * height;
    const pr = Math.max(180, Math.min(width, height) * 0.28);
    const grad = ctx.createRadialGradient(px, py, 0, px, py, pr);
    const alpha = (isLight ? 0.065 : 0.115) * ptrStrength;
    grad.addColorStop(0, isLight ? `rgba(66, 108, 200, ${alpha.toFixed(4)})` : `rgba(124, 196, 248, ${alpha.toFixed(4)})`);
    grad.addColorStop(1, edgeClear);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function HeroDuskCanvas() {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const asciiCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawThemeRef = useRef<((isLight: boolean) => void) | null>(null);

  useLayoutEffect(() => {
    redrawThemeRef.current?.(theme === "light");
  }, [theme]);

  useEffect(() => {
    const container = containerRef.current;
    const glCanvas = glCanvasRef.current;
    const asciiCanvas = asciiCanvasRef.current;
    if (!container || !glCanvas || !asciiCanvas) return;

    const asciiCtx = asciiCanvas.getContext("2d", { alpha: true });
    if (!asciiCtx) return;

    let glState = initWebGl2(glCanvas);
    let fallback2dCtx: CanvasRenderingContext2D | null = null;
    if (!glState) {
      fallback2dCtx = glCanvas.getContext("2d", { alpha: true });
    }
    let glLost = false;

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = mq.matches;
    let isLight = document.documentElement.dataset.theme === "light";

    let width = 0;
    let height = 0;
    let docLeft = 0;
    let docTop = 0;
    let dpr = 1;
    let glDpr = 1;
    let cellW = 12;
    let cellH = 15;

    let atlas: GlyphAtlas | null = null;

    // Precomputed static LUTs per visible ASCII cell (zero trig/exp per cell in drawAscii)
    let cellX: Float32Array = new Float32Array(0);
    let cellY: Float32Array = new Float32Array(0);
    let coreWeightLut: Float32Array = new Float32Array(0);
    let veilWeightLut: Float32Array = new Float32Array(0);
    let phaseALut: Float32Array = new Float32Array(0);
    let phaseBLut: Float32Array = new Float32Array(0);
    let jitterLut: Float32Array = new Float32Array(0);

    // Smooth damped pointer wake state (mouse-only, zero layout cost on move)
    let ptrTargetX = 0.56;
    let ptrTargetY = 0.32;
    let ptrCurX = 0.56;
    let ptrCurY = 0.32;
    let ptrActive = false;
    let ptrStrength = 0;
    let lastFallbackPtrX = -1;
    let lastFallbackPtrY = -1;
    let lastFallbackPtrS = -1;

    let rafId = 0;
    let lastFrameTime = performance.now();
    let lastAsciiDraw = 0;
    let inView = true;

    function measureContainer() {
      const rect = container!.getBoundingClientRect();
      docLeft = rect.left + window.scrollX;
      docTop = rect.top + window.scrollY;
      return {
        nextW: Math.max(1, Math.floor(rect.width)),
        nextH: Math.max(1, Math.floor(rect.height)),
      };
    }

    function rebuildAtlas() {
      atlas = buildGlyphAtlas(isLight, cellW, cellH, dpr);
    }

    function rebuildGeometry() {
      const isNarrow = width < 640;
      cellW = isNarrow ? 11 : 12;
      cellH = isNarrow ? 14 : 15;

      const cols = Math.max(1, Math.ceil(width / cellW));
      const rows = Math.max(1, Math.ceil(height / cellH));
      const invCols = 1 / cols;
      const invRows = 1 / rows;

      const xList: number[] = [];
      const yList: number[] = [];
      const coreList: number[] = [];
      const veilList: number[] = [];
      const phaseAList: number[] = [];
      const phaseBList: number[] = [];
      const jitterList: number[] = [];

      for (let r = 0; r < rows; r++) {
        const ny = (r + 0.5) * invRows;
        const topFade = Math.min(1, Math.max(0.16, ny * 6.0));
        const bottomFade = Math.min(1, Math.max(0, (0.96 - ny) * 3.1));
        const vMask = topFade * bottomFade;
        if (vMask <= 0.015) continue;

        // Asymmetric reading-cone softening behind left headline & right editorial column
        const headDy = (ny - (isNarrow ? 0.17 : 0.19)) / (isNarrow ? 0.145 : 0.145);
        const headDy2 = headDy * headDy;
        const copyDy = (ny - 0.22) / 0.125;
        const copyDy2 = copyDy * copyDy;

        for (let c = 0; c < cols; c++) {
          const nx = (c + 0.5) * invCols;

          // Match Layer 1 diagonal S-curved aurora spine sweeping upper-left -> down-right
          const spine = isNarrow
            ? 0.13 + 0.39 * nx - 0.055 * Math.sin(nx * 4.4 - 0.2)
            : 0.16 + 0.44 * nx - 0.075 * Math.sin(nx * 4.55 - 0.28);

          const warp =
            0.023 * Math.sin(nx * 5.8 + ny * 2.5 + 0.4) +
            0.012 * Math.cos(nx * 10.4 - ny * 5.0);
          const d = ny - spine + warp;

          const widen = 0.76 + 0.76 * nx;
          const sigmaUp = (isNarrow ? 0.048 : 0.056) * widen;
          const sigmaDown = (isNarrow ? 0.115 : 0.144) * widen;
          const sigma = d < 0 ? sigmaUp : sigmaDown;
          const ribbonBody = Math.exp(-(d * d) / (2 * sigma * sigma));

          const coreSigma = (isNarrow ? 0.019 : 0.024) * (0.85 + 0.44 * nx);
          const ridgeCore = Math.exp(-(d * d) / (2 * coreSigma * coreSigma));

          const d2 = d - (isNarrow ? 0.058 : 0.074) * widen + 0.014 * Math.sin(nx * 9.0 + 1.2);
          const foldSigma = (isNarrow ? 0.054 : 0.072) * widen;
          const secondaryFold = Math.exp(-(d2 * d2) / (2 * foldSigma * foldSigma)) * 0.44;

          // Organic wispy pockets so the ASCII field breathes in refined clusters
          const cluster =
            0.64 +
            0.24 * Math.sin(nx * 11.2 + ny * 5.6 + 0.6) * Math.cos(nx * 6.6 - ny * 8.4) +
            0.12 * Math.cos(nx * 18.8 - ny * 13.0);

          // Strong Gaussian reading-cone attenuation behind asymmetric headline & right copy
          const headDx = (nx - (isNarrow ? 0.48 : 0.26)) / (isNarrow ? 0.44 : 0.28);
          let coneAtten = 1 - Math.exp(-(headDx * headDx + headDy2)) * (isNarrow ? 0.78 : 0.86);
          if (!isNarrow) {
            const copyDx = (nx - 0.74) / 0.24;
            coneAtten *= 1 - Math.exp(-(copyDx * copyDx + copyDy2)) * 0.66;
          }

          const mask = vMask * coneAtten * Math.max(0, cluster);
          const coreW = ridgeCore * 0.5 * mask;
          const veilW = (ribbonBody * 0.46 + secondaryFold * 0.34) * mask;

          if (coreW + veilW <= 0.078) continue;

          // Deterministic subtle per-cell threshold dither for feathered ASCII edges
          const h = Math.sin(c * 127.1 + r * 311.7) * 43758.5453;
          const jitter = h - Math.floor(h);

          xList.push(c * cellW);
          yList.push(r * cellH);
          coreList.push(coreW);
          veilList.push(veilW);
          phaseAList.push(nx * 6.8 + ny * 3.4);
          phaseBList.push(nx * 13.2 - ny * 8.6);
          jitterList.push(jitter);
        }
      }

      cellX = Float32Array.from(xList);
      cellY = Float32Array.from(yList);
      coreWeightLut = Float32Array.from(coreList);
      veilWeightLut = Float32Array.from(veilList);
      phaseALut = Float32Array.from(phaseAList);
      phaseBLut = Float32Array.from(phaseBList);
      jitterLut = Float32Array.from(jitterList);

      rebuildAtlas();
    }

    function drawAuroraLayer(now: number, force = false) {
      if (width <= 0 || height <= 0) return;
      const isNarrow = width < 640;

      if (glState && !glLost) {
        const { gl } = glState;
        const t = reduced ? 4.2 : now * 0.001;
        gl.useProgram(glState.program);
        if (glState.vao) gl.bindVertexArray(glState.vao);
        gl.uniform2f(glState.uResolution, glCanvas!.width, glCanvas!.height);
        gl.uniform1f(glState.uTime, t);
        gl.uniform2f(glState.uPointer, ptrCurX, ptrCurY);
        gl.uniform1f(glState.uPointerStrength, reduced ? 0 : ptrStrength);
        gl.uniform1f(glState.uIsLight, isLight ? 1.0 : 0.0);
        gl.uniform1f(glState.uIsNarrow, isNarrow ? 1.0 : 0.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (force) gl.flush();
        return;
      }

      if (fallback2dCtx) {
        const ps = reduced ? 0 : ptrStrength;
        const moved =
          Math.abs(ptrCurX - lastFallbackPtrX) > 0.002 ||
          Math.abs(ptrCurY - lastFallbackPtrY) > 0.002 ||
          Math.abs(ps - lastFallbackPtrS) > 0.004;
        if (!force && !moved) return;
        lastFallbackPtrX = ptrCurX;
        lastFallbackPtrY = ptrCurY;
        lastFallbackPtrS = ps;
        fallback2dCtx.setTransform(glDpr, 0, 0, glDpr, 0, 0);
        drawFallbackAurora2d(fallback2dCtx, width, height, isLight, isNarrow, ptrCurX, ptrCurY, ps);
      }
    }

    function drawAsciiLayer(now: number) {
      if (!asciiCtx || !atlas || width <= 0 || height <= 0) return;

      asciiCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      asciiCtx.clearRect(0, 0, width, height);

      const t = reduced ? 1.8 : now * 0.00036;
      const t08 = t * 0.85;
      const t05 = t * 0.55;
      const t12 = t * 1.25;
      const glyphCount = GLYPHS.length;
      const tierCount = 4;
      const srcW = atlas.cellW * atlas.dpr;
      const srcH = atlas.cellH * atlas.dpr;
      const dstW = atlas.cellW;
      const dstH = atlas.cellH;
      const atlasCanvas = atlas.canvas;
      const n = cellX.length;

      const usePointerGlint = !reduced && ptrStrength > 0.015;
      const px = ptrCurX * width;
      const py = ptrCurY * height;
      const glintRadius = Math.max(130, Math.min(width, height) * 0.22);
      const invGlintR2 = 2.2 / (glintRadius * glintRadius);
      const glintScale = 0.17 * ptrStrength;

      for (let i = 0; i < n; i++) {
        const cx = cellX[i];
        const cy = cellY[i];
        const swell =
          0.74 + 0.26 * Math.sin(phaseALut[i] - t08 + Math.sin(phaseBLut[i] - t05) * 0.8);
        const glint = 0.78 + 0.22 * Math.sin(phaseBLut[i] - t12);
        let lum = coreWeightLut[i] * glint + veilWeightLut[i] * swell;

        if (usePointerGlint) {
          const dx = cx - px;
          const dy = cy - py;
          if (dx > -glintRadius && dx < glintRadius && dy > -glintRadius && dy < glintRadius) {
            lum += Math.exp(-(dx * dx + dy * dy) * invGlintR2) * glintScale;
          }
        }

        // Soft stochastic edge dissolution so outer aurora mist feathers into individual dots
        const threshold = 0.092 + jitterLut[i] * 0.1;
        if (lum <= threshold) continue;

        const norm = Math.min(0.999, (lum - 0.092) / 0.8);
        const gIdx = Math.min(glyphCount - 1, (norm * glyphCount) | 0);
        const tIdx = Math.min(tierCount - 1, (norm * tierCount) | 0);

        asciiCtx.drawImage(
          atlasCanvas,
          gIdx * srcW,
          tIdx * srcH,
          srcW,
          srcH,
          cx,
          cy,
          dstW,
          dstH
        );
      }
    }

    function renderAll(now: number, force = false) {
      drawAuroraLayer(now, force);
      drawAsciiLayer(now);
      lastAsciiDraw = now;
    }

    function resize() {
      const { nextW, nextH } = measureContainer();
      const nextDpr = Math.min(2, window.devicePixelRatio || 1);
      const nextGlDpr = Math.min(1.5, window.devicePixelRatio || 1);

      const dimsChanged =
        Math.abs(nextW - width) > 1 ||
        Math.abs(nextH - height) > 1 ||
        nextDpr !== dpr ||
        nextGlDpr !== glDpr;

      if (!dimsChanged && atlas) return;

      width = nextW;
      height = nextH;
      dpr = nextDpr;
      glDpr = nextGlDpr;

      glCanvas!.width = Math.max(1, Math.round(width * glDpr));
      glCanvas!.height = Math.max(1, Math.round(height * glDpr));
      if (glState && !glLost) {
        glState.gl.viewport(0, 0, glCanvas!.width, glCanvas!.height);
      }

      asciiCanvas!.width = Math.max(1, Math.round(width * dpr));
      asciiCanvas!.height = Math.max(1, Math.round(height * dpr));

      rebuildGeometry();
      renderAll(performance.now(), true);
    }

    function frame(now: number) {
      if (!inView || document.hidden || reduced) {
        rafId = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) * 0.001));
      lastFrameTime = now;

      // Smooth damped pointer interpolation
      const posEase = 1 - Math.exp(-dt * 5.2);
      const strengthEase = 1 - Math.exp(-dt * (ptrActive ? 4.4 : 2.5));
      ptrCurX += (ptrTargetX - ptrCurX) * posEase;
      ptrCurY += (ptrTargetY - ptrCurY) * posEase;
      ptrStrength += ((ptrActive ? 1 : 0) - ptrStrength) * strengthEase;
      if (!ptrActive && ptrStrength < 0.001) ptrStrength = 0;

      // Layer 1 (WebGL2 aurora shader) updates fluidly; 2D fallback only redraws when needed
      drawAuroraLayer(now, false);

      // Layer 2 (ASCII sprites) updates serenely at ~24 FPS
      if (now - lastAsciiDraw >= 42) {
        lastAsciiDraw = now;
        drawAsciiLayer(now);
      }

      rafId = requestAnimationFrame(frame);
    }

    function maybeStart() {
      if (inView && !document.hidden && !reduced) {
        if (!rafId) {
          lastFrameTime = performance.now();
          rafId = requestAnimationFrame(frame);
        }
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function applyTheme(nextLight: boolean) {
      if (isLight === nextLight && atlas) return;
      isLight = nextLight;
      rebuildAtlas();
      renderAll(performance.now(), true);
    }

    redrawThemeRef.current = applyTheme;

    const themeObserver = new MutationObserver(() => {
      const nextLight = document.documentElement.dataset.theme === "light";
      applyTheme(nextLight);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    const io = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (!inView) ptrActive = false;
        maybeStart();
      },
      { threshold: 0.01 }
    );
    io.observe(container);

    let resizeTimer = 0;
    const scheduleResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 90);
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            scheduleResize();
          })
        : null;
    ro?.observe(container);

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduced || !inView || width <= 0 || height <= 0) return;
      const localX = e.clientX + window.scrollX - docLeft;
      const localY = e.clientY + window.scrollY - docTop;
      if (localX >= -80 && localX <= width + 80 && localY >= -80 && localY <= height + 80) {
        ptrTargetX = Math.max(0, Math.min(1, localX / width));
        ptrTargetY = Math.max(0, Math.min(1, localY / height));
        ptrActive = true;
      } else {
        ptrActive = false;
      }
    };

    const onPointerCancel = () => {
      ptrActive = false;
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      glLost = true;
    };

    const onContextRestored = () => {
      glLost = false;
      disposeWebGl2(glState);
      glState = initWebGl2(glCanvas);
      if (glState) {
        glState.gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        drawAuroraLayer(performance.now(), true);
      }
    };

    const onMq = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        ptrActive = false;
        ptrStrength = 0;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        renderAll(performance.now(), true);
      } else {
        maybeStart();
      }
    };

    window.addEventListener("resize", scheduleResize, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("blur", onPointerCancel, { passive: true });
    document.addEventListener("mouseleave", onPointerCancel, { passive: true });
    document.addEventListener("visibilitychange", maybeStart);
    glCanvas.addEventListener("webglcontextlost", onContextLost);
    glCanvas.addEventListener("webglcontextrestored", onContextRestored);
    mq.addEventListener?.("change", onMq);

    let disposed = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed && width > 0 && height > 0) {
          rebuildAtlas();
          drawAsciiLayer(performance.now());
        }
      });
    }

    resize();
    maybeStart();

    return () => {
      disposed = true;
      redrawThemeRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      themeObserver.disconnect();
      io.disconnect();
      ro?.disconnect();
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", scheduleResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", onPointerCancel);
      document.removeEventListener("mouseleave", onPointerCancel);
      document.removeEventListener("visibilitychange", maybeStart);
      glCanvas.removeEventListener("webglcontextlost", onContextLost);
      glCanvas.removeEventListener("webglcontextrestored", onContextRestored);
      mq.removeEventListener?.("change", onMq);
      disposeWebGl2(glState);
      glState = null;
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <canvas
        ref={glCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      <canvas
        ref={asciiCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
    </div>
  );
}
