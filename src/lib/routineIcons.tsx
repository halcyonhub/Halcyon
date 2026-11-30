import { useRef, useState } from "react";
import {
  Workflow,
  Zap,
  CalendarClock,
  Sparkles,
  Flame,
  Swords,
  Compass,
  Moon,
  Sun,
  Clock,
  Rocket,
  Shield,
  Palette,
  Check,
  type IconComponent,
} from "../components/icons";
import { cn } from "./utils";

export type RoutineIconId =
  | "workflow"
  | "zap"
  | "calendar"
  | "sparkles"
  | "flame"
  | "swords"
  | "compass"
  | "moon"
  | "sun"
  | "clock"
  | "rocket"
  | "shield";

export const ROUTINE_ICONS: Array<{ id: RoutineIconId; label: string; Icon: IconComponent }> = [
  { id: "workflow", label: "Flow", Icon: Workflow },
  { id: "zap", label: "Fast", Icon: Zap },
  { id: "calendar", label: "Weekly", Icon: CalendarClock },
  { id: "sparkles", label: "Sparkles", Icon: Sparkles },
  { id: "flame", label: "Flame", Icon: Flame },
  { id: "swords", label: "Combat", Icon: Swords },
  { id: "compass", label: "Explore", Icon: Compass },
  { id: "moon", label: "Night", Icon: Moon },
  { id: "sun", label: "Morning", Icon: Sun },
  { id: "clock", label: "Timed", Icon: Clock },
  { id: "rocket", label: "Boost", Icon: Rocket },
  { id: "shield", label: "Safe", Icon: Shield },
];

export const ROUTINE_PRESET_COLORS: string[] = [
  "#62a8dc", // Arknights Cerulean
  "#d6b46a", // Genshin Gold
  "#a696d6", // Star Rail Violet
  "#82be90", // Mineral Sage
  "#6ba8a9", // Mineral Teal
  "#e08e52", // ZZZ Orange
  "#d48ca8", // Muted Plum Rose
  "#e07589", // NIKKE Rose Pink
];

export function getRoutineIconComponent(id?: string | null): IconComponent {
  return ROUTINE_ICONS.find((x) => x.id === id)?.Icon ?? Workflow;
}

export function getRoutineColor(color?: string | null): string {
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) return color;
  return "#7E97B8";
}

/* ===========================
   HSV <-> HEX COLOR HELPERS
=========================== */

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return { h: 213, s: 0.62, v: 0.98 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/* ===========================
   ICON + COLOR PICKER POPOVER BODY
=========================== */

export function RoutineAppearancePicker({
  icon,
  color,
  onChangeIcon,
  onChangeColor,
}: {
  icon: string;
  color: string;
  onChangeIcon: (next: RoutineIconId) => void;
  onChangeColor: (next: string) => void;
}) {
  const safeColor = getRoutineColor(color);
  const [showCustom, setShowCustom] = useState(
    !ROUTINE_PRESET_COLORS.includes(safeColor.toLowerCase())
  );
  const [hsv, setHsv] = useState(() => hexToHsv(safeColor));
  const [hexDraft, setHexDraft] = useState(safeColor);
  const rectRef = useRef<HTMLDivElement | null>(null);

  const commitHsv = (next: { h: number; s: number; v: number }) => {
    setHsv(next);
    const hex = hsvToHex(next.h, next.s, next.v);
    setHexDraft(hex);
    onChangeColor(hex);
  };

  const handleRectPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = rectRef.current?.getBoundingClientRect();
    if (!box) return;
    const s = clamp((e.clientX - box.left) / box.width, 0, 1);
    const v = clamp(1 - (e.clientY - box.top) / box.height, 0, 1);
    commitHsv({ ...hsv, s, v });
  };

  const handleHexInput = (val: string) => {
    setHexDraft(val);
    const normalized = val.startsWith("#") ? val : `#${val}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
      setHsv(hexToHsv(normalized));
      onChangeColor(normalized.toLowerCase());
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Icon Grid */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-[var(--text-subtle)]">
          Icon
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {ROUTINE_ICONS.map(({ id, label, Icon }) => {
            const active = (icon || "workflow") === id;
            return (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => onChangeIcon(id)}
                style={
                  active
                    ? {
                        borderColor: `${safeColor}88`,
                        backgroundColor: `${safeColor}20`,
                        color: safeColor,
                      }
                    : undefined
                }
                className={cn(
                  "btn-press inline-flex h-8 w-full items-center justify-center rounded-lg border transition-colors",
                  active
                    ? ""
                    : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Color Presets + Custom Color Rectangle Toggle */}
      <div>
        <div className="mb-1.5 text-[11px] font-medium text-[var(--text-subtle)]">
          Color
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ROUTINE_PRESET_COLORS.map((preset) => {
            const selected = safeColor.toLowerCase() === preset.toLowerCase();
            return (
              <button
                key={preset}
                type="button"
                title={preset}
                onClick={() => {
                  setHsv(hexToHsv(preset));
                  setHexDraft(preset);
                  onChangeColor(preset);
                }}
                style={{ backgroundColor: preset }}
                className={cn(
                  "btn-press inline-flex h-6 w-6 items-center justify-center rounded-full border-2 transition-transform",
                  selected
                    ? "border-[#ece7df] scale-110 shadow-md"
                    : "border-transparent opacity-85 hover:opacity-100"
                )}
              >
                {selected && <Check className="h-3 w-3 text-[#131215] stroke-[3]" />}
              </button>
            );
          })}

          {/* Last option: Custom Color Rectangle + Hex Picker */}
          <button
            type="button"
            title="Custom color picker & hex code"
            onClick={() => setShowCustom((s) => !s)}
            className={cn(
              "btn-press inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium",
              showCustom
                ? "border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            )}
          >
            <Palette className="h-3 w-3" />
            <span>Custom</span>
          </button>
        </div>

        {/* Custom 2D Color Rectangle + Hue Slider + Hex Code Input */}
        {showCustom && (
          <div className="mt-2.5 space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5">
            {/* Saturation / Brightness 2D Color Rectangle */}
            <div
              ref={rectRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleRectPointer(e);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleRectPointer(e);
              }}
              style={{
                backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
                backgroundImage:
                  "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
              }}
              className="relative h-[108px] w-full cursor-crosshair rounded-lg border border-[var(--border-strong)] select-none touch-none"
            >
              <span
                style={{
                  left: `${hsv.s * 100}%`,
                  top: `${(1 - hsv.v) * 100}%`,
                  backgroundColor: safeColor,
                }}
                className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#ece7df] shadow-md"
              />
            </div>

            {/* Hue Slider */}
            <input
              type="range"
              min={0}
              max={359}
              value={hsv.h}
              onChange={(e) => commitHsv({ ...hsv, h: Number(e.target.value) })}
              aria-label="Hue"
              style={{
                background:
                  "linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
              }}
              className="h-2.5 w-full cursor-pointer appearance-none rounded-full"
            />

            {/* Hex Code Input */}
            <div className="flex items-center gap-2">
              <span
                className="h-6 w-6 shrink-0 rounded-md border border-[var(--border-strong)]"
                style={{ backgroundColor: safeColor }}
              />
              <input
                type="text"
                value={hexDraft}
                onChange={(e) => handleHexInput(e.target.value)}
                maxLength={7}
                placeholder="#7E97B8"
                className="font-mono-tech h-7 flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
