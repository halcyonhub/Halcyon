import { useMemo, useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { cn } from "../lib/utils";

// Curated Braille stipple ramp matching Halcyon's celestial dither aesthetic
// (avoids dense brick-like blocks while giving crisp cryptographic texture)
const BRAILLE_GLYPHS = [
  "⠁", "⠂", "⠃", "⠄", "⠅", "⠆", "⠇", "⠈",
  "⠉", "⠊", "⠋", "⠌", "⠍", "⠎", "⠏", "⠐",
  "⠒", "⠓", "⠔", "⠕", "⠖", "⠗", "⠘", "⠙",
  "⠚", "⠛", "⠜", "⠝", "⠞", "⠟", "⠠", "⠡",
  "⠢", "⠣", "⠤", "⠥", "⠦", "⠧", "⠨", "⠩",
  "⠪", "⠫", "⠬", "⠭", "⠮", "⠯", "⠰", "⠱",
  "⠲", "⠳", "⠴", "⠵", "⠶", "⠷", "⠸", "⠹",
  "⠺", "⠻", "⠼", "⠽", "⠾", "⠿", "⣿", "⣾",
];

function buildBrailleVeil(value: string): string {
  if (!value) return "";
  // Deterministic per-character hash so the stipple pattern subtly shifts as you type/paste
  // without ever leaking character identity or exact length
  const len = Math.max(16, Math.min(58, value.length));
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let out = "";
  for (let i = 0; i < len; i++) {
    h ^= (i + 1) * 374761393;
    h = Math.imul(h, 668265263);
    const idx = ((h >>> 16) + i * 7) % BRAILLE_GLYPHS.length;
    out += BRAILLE_GLYPHS[idx];
  }
  return out;
}

function extractSafeWebhookPrefix(value: string): string | null {
  const m = value
    .trim()
    .match(/^https?:\/\/((?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/)/i);
  if (!m) return null;
  return m[1].replace(/^discordapp\.com/i, "discord.com");
}

export interface SecretFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  kind?: "webhook" | "token";
  size?: "sm" | "md";
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
}

export function SecretField({
  value,
  onChange,
  placeholder,
  kind = "token",
  size = "md",
  className,
  inputClassName,
  ariaLabel,
}: SecretFieldProps) {
  const [revealed, setRevealed] = useState(false);
  const [animateToggle, setAnimateToggle] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);

  const hasValue = value.length > 0;
  const veiled = hasValue && !revealed;

  const safePrefix = useMemo(
    () => (kind === "webhook" ? extractSafeWebhookPrefix(value) : null),
    [kind, value]
  );

  const brailleStrip = useMemo(() => {
    if (!hasValue) return "";
    const secretPart = safePrefix ? value.slice(value.indexOf(safePrefix) + safePrefix.length) : value;
    return buildBrailleVeil(secretPart || value);
  }, [hasValue, safePrefix, value]);

  const heightCls = size === "sm" ? "h-8" : "h-9";

  return (
    <div
      className={cn(
        "group/secret relative flex items-center rounded-lg border bg-[var(--bg-canvas)] transition-colors duration-150 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[rgba(236,231,223,0.28)]",
        focused
          ? "border-[var(--border-strong)]"
          : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]/70",
        heightCls,
        className
      )}
    >
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setHasSelection(false);
        }}
        onSelect={(e) => {
          const el = e.currentTarget;
          setHasSelection((el.selectionStart ?? 0) !== (el.selectionEnd ?? 0));
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        className={cn(
          "secret-field-input font-mono-tech h-full w-full bg-transparent pl-3 pr-9 text-[12px] placeholder:text-[var(--text-subtle)] outline-none",
          !revealed
            ? cn(
                "secret-field-input-veiled",
                veiled ? "caret-transparent" : "caret-[var(--text-primary)]"
              )
            : "text-[var(--text-primary)]",
          inputClassName
        )}
      />

      {/* Halcyon Braille-stipple cryptographic veil */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-3 right-9 flex items-center gap-2 overflow-hidden",
          animateToggle && "transition-[opacity,transform,filter] duration-150 ease-[var(--ease-out)]",
          veiled
            ? "opacity-100 scale-100 blur-0"
            : "opacity-0 scale-[0.985] blur-[2px]"
        )}
      >
        {safePrefix ? (
          <span
            className={cn(
              "font-mono-tech shrink-0 rounded-sm text-[11.5px] text-[var(--text-muted)] transition-colors duration-100",
              veiled && hasSelection && "bg-[#d6b46a]/15 text-[var(--text-secondary)]"
            )}
          >
            {safePrefix}
          </span>
        ) : (
          <Lock className="h-3 w-3 shrink-0 text-[var(--text-subtle)]" />
        )}
        <span
          className={cn(
            "font-mono-tech min-w-0 flex-1 overflow-hidden whitespace-nowrap rounded-sm text-[13px] tracking-[0.12em] text-[#d6b46a]/75 select-none transition-colors duration-100",
            veiled && hasSelection && "bg-[#d6b46a]/15 text-[#d6b46a]"
          )}
          style={{
            maskImage:
              "linear-gradient(to right, black 0%, black 76%, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to right, black 0%, black 76%, transparent 100%)",
          }}
        >
          {brailleStrip}
        </span>
      </div>

      {/* Reveal / Hide toggle */}
      <button
        type="button"
        disabled={!hasValue}
        onClick={() => {
          setAnimateToggle(true);
          setRevealed((r) => !r);
        }}
        title={revealed ? "Hide secret" : "Reveal secret"}
        aria-label={revealed ? "Hide secret" : "Reveal secret"}
        className={cn(
          "btn-press absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-subtle)] transition-[opacity,background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          hasValue ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
      >
        {revealed ? (
          <EyeOff className="h-3.5 w-3.5" />
        ) : (
          <Eye className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}
