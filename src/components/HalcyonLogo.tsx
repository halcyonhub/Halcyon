import { useId } from "react";

interface HalcyonLogoProps {
  size?: number;
  className?: string;
  framed?: boolean;
}

interface PixelRect {
  x: number;
  y: number;
  s: number;
  op?: number;
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

const RING_CX = 16;
const RING_CY = 16;
const RING_RX = 12.6;
const RING_RY = 4.2;
const RING_RAD = (-24 * Math.PI) / 180;
const RING_COS = Math.cos(RING_RAD);
const RING_SIN = Math.sin(RING_RAD);

function isNearFrontRing(px: number, py: number, threshold: number): boolean {
  const dx = px - RING_CX;
  const dy = py - RING_CY;
  const lx = dx * RING_COS + dy * RING_SIN;
  const ly = -dx * RING_SIN + dy * RING_COS;
  if (ly < -0.25) return false;
  let minD2 = Infinity;
  for (let i = 0; i <= 48; i++) {
    const theta = (i / 48) * Math.PI;
    const ex = RING_RX * Math.cos(theta);
    const ey = RING_RY * Math.sin(theta);
    const d2 = (lx - ex) * (lx - ex) + (ly - ey) * (ly - ey);
    if (d2 < minD2) minD2 = d2;
  }
  return minD2 < threshold * threshold;
}

function buildOrbPixels(step: number, orbR: number): PixelRect[] {
  const cx = 16;
  const cy = 16;
  const len = Math.hypot(-0.55, -0.55, 0.63);
  const lx = -0.55 / len;
  const ly = -0.55 / len;
  const lz = 0.63 / len;
  const knockoutRadius = step * 1.42;

  const rects: PixelRect[] = [];
  const x0 = cx - orbR - step;
  const x1 = cx + orbR + step;
  const y0 = cy - orbR - step;
  const y1 = cy + orbR + step;
  const s = Number((step + 0.06).toFixed(2));

  let gy = 0;
  for (let y = y0; y <= y1; y += step, gy++) {
    let gx = 0;
    for (let x = x0; x <= x1; x += step, gx++) {
      const pcx = x + step * 0.5;
      const pcy = y + step * 0.5;
      const dx = (pcx - cx) / orbR;
      const dy = (pcy - cy) / orbR;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1.0) continue;
      if (isNearFrontRing(pcx, pcy, knockoutRadius)) continue;

      const nz = Math.sqrt(Math.max(0, 1.0 - d2));
      const raw = dx * lx + dy * ly + nz * lz;
      const lum = Math.max(0, Math.min(1, Math.pow(Math.max(0, raw + 0.1), 1.02)));
      const threshold = (BAYER4[gy & 3][gx & 3] + 0.5) / 16.0;

      if (lum >= 0.68 || lum > threshold) {
        rects.push({
          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
          s,
        });
      }
    }
  }
  return rects;
}

function buildRingPixels(step: number, half: "front" | "back", boldFront: boolean): PixelRect[] {
  const rects: PixelRect[] = [];
  const seen = new Set<string>();
  const count = 120;
  const s = Number((half === "front" ? step * (boldFront ? 1.18 : 1.06) : step * 0.96).toFixed(2));
  const op = half === "front" ? 1 : 0.48;

  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const isFront = Math.sin(theta) >= 0;
    if ((half === "front" && !isFront) || (half === "back" && isFront)) continue;
    if (half === "back" && !boldFront && i % 4 === 1) continue;

    const lx = RING_RX * Math.cos(theta);
    const ly = RING_RY * Math.sin(theta);
    const x = RING_CX + lx * RING_COS - ly * RING_SIN;
    const y = RING_CY + lx * RING_SIN + ly * RING_COS;
    const gx = Math.round(x / step);
    const gy = Math.round(y / step);
    const key = `${gx},${gy}`;
    if (seen.has(key)) continue;
    seen.add(key);

    rects.push({
      x: Number((gx * step - step * 0.5).toFixed(2)),
      y: Number((gy * step - step * 0.5).toFixed(2)),
      s,
      op,
    });
  }
  return rects;
}

const STANDARD_GEOM = {
  orb: buildOrbPixels(0.96, 8.4),
  back: buildRingPixels(0.96, "back", false),
  front: buildRingPixels(0.96, "front", false),
};

const COMPACT_GEOM = {
  orb: buildOrbPixels(1.5, 8.6),
  back: buildRingPixels(1.5, "back", true),
  front: buildRingPixels(1.5, "front", true),
};

export function HalcyonLogo({ size = 18, className, framed = true }: HalcyonLogoProps) {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const borderId = `${uid}-border`;
  const glowId = `${uid}-glow`;
  const compact = size <= 24;
  const geom = compact ? COMPACT_GEOM : STANDARD_GEOM;
  const ink = framed ? "#eee9e1" : "currentColor";

  return (
    <svg
      width={size}
      height={size}
      viewBox={framed ? "0 0 32 32" : "2 2 28 28"}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {framed && (
        <defs>
          <linearGradient id={bgId} x1="16" y1="1" x2="16" y2="31" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1d1b23" />
            <stop offset="1" stopColor="#100f14" />
          </linearGradient>
          <linearGradient id={borderId} x1="16" y1="1" x2="16" y2="31" gradientUnits="userSpaceOnUse">
            <stop stopColor="#3c3847" />
            <stop offset="1" stopColor="#1d1b23" />
          </linearGradient>
          <radialGradient id={glowId} cx="15.5" cy="15.5" r="11.5" gradientUnits="userSpaceOnUse">
            <stop stopColor="#ece7df" stopOpacity="0.12" />
            <stop offset="1" stopColor="#ece7df" stopOpacity="0" />
          </radialGradient>
        </defs>
      )}

      {framed && (
        <>
          <rect
            x="1.5"
            y="1.5"
            width="29"
            height="29"
            rx="7.5"
            fill={`url(#${bgId})`}
            stroke={`url(#${borderId})`}
            strokeWidth={compact ? "1.45" : "1.05"}
            shapeRendering="geometricPrecision"
          />
          <circle cx="15.5" cy="15.5" r="11.5" fill={`url(#${glowId})`} shapeRendering="geometricPrecision" />
        </>
      )}

      <g fill={ink}>
        {geom.back.map((p, i) => (
          <rect key={i} x={p.x} y={p.y} width={p.s} height={p.s} opacity={p.op} />
        ))}
      </g>

      <g fill={ink}>
        {geom.orb.map((p, i) => (
          <rect key={i} x={p.x} y={p.y} width={p.s} height={p.s} />
        ))}
      </g>

      <g fill={ink}>
        {geom.front.map((p, i) => (
          <rect key={i} x={p.x} y={p.y} width={p.s} height={p.s} opacity={p.op} />
        ))}
      </g>
    </svg>
  );
}
