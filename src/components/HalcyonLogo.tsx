import { useId } from "react";

interface HalcyonLogoProps {
  size?: number;
  className?: string;
  framed?: boolean;
}

interface PixelRun {
  x: number;
  y: number;
  w: number;
}

interface LogoGeometry {
  gridSize: number;
  primary: PixelRun[];
  secondary: PixelRun[];
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

function insideRoundedBox(x: number, y: number, n: number): boolean {
  const ux = Math.abs(x - (n - 1) / 2);
  const uy = Math.abs(y - (n - 1) / 2);
  const half = n * 0.45;
  const corner = n * 0.22;
  if (ux > half || uy > half) return false;
  if (ux > half - corner && uy > half - corner) {
    return Math.hypot(ux - (half - corner), uy - (half - corner)) <= corner;
  }
  return true;
}

function evalRingPlane(
  x: number,
  y: number,
  cx: number,
  cy: number,
  orbR: number,
  tiltDeg: number,
  flatten: number
): { ringR: number; ly: number } {
  const rad = (tiltDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const ringY = ly / flatten;
  const ringR = Math.hypot(lx, ringY) / orbR;
  return { ringR, ly };
}

function buildGrandRingMacro(compact: boolean, framed: boolean): LogoGeometry {
  const n = compact ? 24 : 48;
  const grid: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));

  const cx = n * 0.46;
  const cy = n * 0.51;
  const orbR = n * 0.3;

  const lLen = Math.hypot(-0.62, -0.58, 0.53);
  const lx = -0.62 / lLen;
  const ly = -0.58 / lLen;
  const lz = 0.53 / lLen;

  const stars: ReadonlyArray<readonly [number, number, number]> = compact
    ? [[19, 5, 1]]
    : [
        [37, 9, 1],
        [36, 9, 2],
        [38, 9, 2],
        [37, 8, 2],
        [37, 10, 2],
        [10, 9, 2],
        [38, 37, 2],
      ];

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!framed && !insideRoundedBox(x, y, n)) continue;

      const dx = x - cx;
      const dy = y - cy;
      const rn = Math.hypot(dx, dy) / orbR;
      const rp = evalRingPlane(x, y, cx, cy, orbR, -28, 0.32);
      const b4 = (BAYER4[y & 3][x & 3] + 0.5) / 16;
      const isFront = rp.ly >= -0.4;

      // Sweeping front Cassini twin-band ring
      if (isFront && rp.ringR >= 1.32 && rp.ringR <= 2.65) {
        if (rp.ringR >= 1.48 && rp.ringR <= 1.88) {
          const edge = Math.min((rp.ringR - 1.48) / 0.08, (1.88 - rp.ringR) / 0.08);
          const lum = Math.min(1, 0.58 + edge * 0.55);
          if (lum > b4) grid[y][x] = 1;
          continue;
        }
        if (rp.ringR > 1.88 && rp.ringR < 2.04) {
          // Cassini division gap
          continue;
        }
        if (rp.ringR >= 2.04 && rp.ringR <= 2.58) {
          const t = (rp.ringR - 2.04) / 0.54;
          const lum = Math.pow(1 - t, 0.8) * 0.8;
          if (lum > b4) {
            grid[y][x] = 1;
          } else if (!compact && lum > 0.2 && ((x + y) & 1) === 0) {
            grid[y][x] = 2;
          }
          continue;
        }
        // Clean eclipse breathing gap between orb and front ring
        if (rn <= 1.0) continue;
      }

      // 1-bit Bayer crescent sphere
      if (rn <= 1.0) {
        const nx = dx / orbR;
        const ny = dy / orbR;
        const nz = Math.sqrt(Math.max(0, 1 - rn * rn));
        const ndl = nx * lx + ny * ly + nz * lz;
        let lum = Math.pow(Math.max(0, Math.min(1, (ndl + 0.14) / 0.96)), 1.18);
        if (rn > 0.87 && ndl > 0.05) lum = Math.max(lum, 0.82);

        if (lum > b4) {
          grid[y][x] = 1;
        } else if (!compact && rn > 0.9 && ndl <= 0.05 && ((x + y) & 1) === 0 && (x & 1) === 0) {
          grid[y][x] = 2;
        }
        continue;
      }

      // Muted 1-bit dithered back ring with matching Cassini gap
      if (!isFront && rp.ringR >= 1.48 && rp.ringR <= 2.45) {
        if (rp.ringR > 1.88 && rp.ringR < 2.04) continue;
        const lum = rp.ringR <= 1.88 ? 0.45 : 0.24;
        if (lum > b4) grid[y][x] = 2;
      }
    }
  }

  for (const [sx, sy, val] of stars) {
    if (sx < n && sy < n && (framed || insideRoundedBox(sx, sy, n)) && grid[sy][sx] === 0) {
      grid[sy][sx] = val;
    }
  }

  const primary: PixelRun[] = [];
  const secondary: PixelRun[] = [];

  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      const val = grid[y][x];
      if (val === 0) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < n && grid[y][x + w] === val) w++;
      (val === 1 ? primary : secondary).push({ x, y, w });
      x += w;
    }
  }

  return { gridSize: n, primary, secondary };
}

const STANDARD_FRAMED = buildGrandRingMacro(false, true);
const STANDARD_UNFRAMED = buildGrandRingMacro(false, false);
const COMPACT_FRAMED = buildGrandRingMacro(true, true);
const COMPACT_UNFRAMED = buildGrandRingMacro(true, false);

export function HalcyonLogo({ size = 18, className, framed = true }: HalcyonLogoProps) {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const borderId = `${uid}-border`;
  const glowId = `${uid}-glow`;
  const clipId = `${uid}-clip`;

  const compact = size <= 24;
  const geom = compact
    ? framed
      ? COMPACT_FRAMED
      : COMPACT_UNFRAMED
    : framed
      ? STANDARD_FRAMED
      : STANDARD_UNFRAMED;

  const n = geom.gridSize;
  const pad = n * 0.045;
  const boxSize = n - pad * 2;
  const rx = n * 0.235;
  const strokeWidth = compact ? n * 0.044 : n * 0.032;
  const glowCx = n * 0.42;
  const glowCy = n * 0.46;
  const glowR = n * 0.44;
  const ink = framed ? "#eee9e1" : "currentColor";

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${n} ${n}`}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {framed && (
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="0" y2={n} gradientUnits="userSpaceOnUse">
            <stop stopColor="#1d1b23" />
            <stop offset="1" stopColor="#100f14" />
          </linearGradient>
          <linearGradient id={borderId} x1="0" y1="0" x2="0" y2={n} gradientUnits="userSpaceOnUse">
            <stop stopColor="#3f3b4b" />
            <stop offset="1" stopColor="#1d1b23" />
          </linearGradient>
          <radialGradient id={glowId} cx={glowCx} cy={glowCy} r={glowR} gradientUnits="userSpaceOnUse">
            <stop stopColor="#ece7df" stopOpacity="0.13" />
            <stop offset="1" stopColor="#ece7df" stopOpacity="0" />
          </radialGradient>
          <clipPath id={clipId}>
            <rect
              x={pad + strokeWidth * 0.5}
              y={pad + strokeWidth * 0.5}
              width={boxSize - strokeWidth}
              height={boxSize - strokeWidth}
              rx={rx - strokeWidth * 0.5}
            />
          </clipPath>
        </defs>
      )}

      {framed && (
        <>
          <rect
            x={pad}
            y={pad}
            width={boxSize}
            height={boxSize}
            rx={rx}
            fill={`url(#${bgId})`}
            shapeRendering="geometricPrecision"
          />
          <circle
            cx={glowCx}
            cy={glowCy}
            r={glowR}
            fill={`url(#${glowId})`}
            clipPath={`url(#${clipId})`}
            shapeRendering="geometricPrecision"
          />
        </>
      )}

      <g clipPath={framed ? `url(#${clipId})` : undefined}>
        <g fill={ink} opacity="0.4">
          {geom.secondary.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height="1" />
          ))}
        </g>
        <g fill={ink}>
          {geom.primary.map((r, i) => (
            <rect key={i} x={r.x} y={r.y} width={r.w} height="1" />
          ))}
        </g>
      </g>

      {framed && (
        <rect
          x={pad}
          y={pad}
          width={boxSize}
          height={boxSize}
          rx={rx}
          fill="none"
          stroke={`url(#${borderId})`}
          strokeWidth={strokeWidth}
          shapeRendering="geometricPrecision"
        />
      )}
    </svg>
  );
}
