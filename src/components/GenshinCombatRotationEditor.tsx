import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileCode2,
  Lock,
  Plus,
  Save,
  Search,
  Shield,
  Swords,
  Trash2,
  Users,
  X,
  Zap,
} from "./icons";
import { HalcyonSelect, type SelectOption } from "./HalcyonSelect";
import { PixelLoader } from "./PixelLoader";
import { SegmentedControl } from "./SegmentedControl";
import { halcyonToast } from "../lib/halcyonToast";
import { gentleEase } from "../lib/motion";
import {
  deleteBetterGiCombatStrategy,
  listBetterGiAvatars,
  listBetterGiCombatStrategies,
  loadBetterGiCombatStrategy,
  saveBetterGiCombatStrategy,
  type BetterGiAvatarInfo,
  type BetterGiStrategySummary,
} from "../lib/tauri";
import { cn } from "../lib/utils";

/* ===========================
   CONSTANTS & TYPES
=========================== */

export const BETTERGI_AUTO_STRATEGY = "根据队伍自动选择";
const PROTECTED_DEFAULT_STRATEGY = "万能战斗策略";

type EditorMode = "visual" | "raw";

type ActionChipKind =
  | "e"
  | "e_hold"
  | "q"
  | "safe_burst"
  | "attack"
  | "charge"
  | "dash"
  | "jump"
  | "wait"
  | "move"
  | "check"
  | "ready"
  | "custom";

type MoveDirection = "w" | "a" | "s" | "d";

interface RotationActionChip {
  id: string;
  kind: ActionChipKind;
  duration?: string;
  direction?: MoveDirection;
  customText?: string;
}

interface RotationStep {
  id: string;
  character: string;
  actions: RotationActionChip[];
  comment?: string;
}

interface ValidationIssue {
  line: number;
  severity: "warning" | "info";
  title: string;
  detail: string;
}

export interface GenshinCombatRotationEditorProps {
  activeStrategy: string;
  onSelectStrategy: (name: string) => void;
  disabled?: boolean;
  onStrategiesChanged?: (strategies: BetterGiStrategySummary[]) => void;
}

/* ===========================
   ELEMENT METADATA & AVATAR HELPERS
=========================== */

const ELEMENT_META: Record<string, { label: string; color: string }> = {
  pyro: { label: "Pyro", color: "var(--gi-pyro)" },
  火: { label: "Pyro", color: "var(--gi-pyro)" },
  hydro: { label: "Hydro", color: "var(--gi-hydro)" },
  水: { label: "Hydro", color: "var(--gi-hydro)" },
  anemo: { label: "Anemo", color: "var(--gi-anemo)" },
  风: { label: "Anemo", color: "var(--gi-anemo)" },
  electro: { label: "Electro", color: "var(--gi-electro)" },
  雷: { label: "Electro", color: "var(--gi-electro)" },
  dendro: { label: "Dendro", color: "var(--gi-dendro)" },
  草: { label: "Dendro", color: "var(--gi-dendro)" },
  cryo: { label: "Cryo", color: "var(--gi-cryo)" },
  冰: { label: "Cryo", color: "var(--gi-cryo)" },
  geo: { label: "Geo", color: "var(--gi-geo)" },
  岩: { label: "Geo", color: "var(--gi-geo)" },
};

function getElementMeta(raw: string): { label: string; color: string } {
  const key = raw.trim().toLowerCase();
  return (
    ELEMENT_META[key] ??
    ELEMENT_META[raw.trim()] ?? {
      label: raw.trim() || "Other",
      color: "var(--text-subtle)",
    }
  );
}

function formatCd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "—";
  return Number.isInteger(val) ? `${val}s` : `${val.toFixed(1)}s`;
}

let uidCounter = 0;
function nextUid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}_${uidCounter}`;
}

/* ===========================
   BETTERGI DSL PARSER / SERIALIZER / VALIDATOR
=========================== */

const ACTION_KEYWORDS = new Set([
  "wait",
  "keypress",
  "keydown",
  "keyup",
  "click",
  "moveby",
  "mousedown",
  "mouseup",
  "check",
  "ready",
  "charge",
  "attack",
  "walk",
  "dash",
  "jump",
  "skill",
  "burst",
  "e",
  "q",
  "w",
  "a",
  "s",
  "d",
  "j",
]);

const MACRO_ONLY_COMMANDS = new Set([
  "keydown",
  "keyup",
  "keypress",
  "click",
  "mousedown",
  "mouseup",
  "moveby",
  "wait",
]);

const COMBAT_CONFIRM_COMMANDS = new Set([
  "e",
  "skill",
  "q",
  "burst",
  "attack",
  "charge",
  "dash",
  "jump",
  "w",
  "a",
  "s",
  "d",
  "walk",
  "j",
  "check",
  "ready",
]);

function splitActionTokens(rawActions: string): string[] {
  const out: string[] = [];
  let buf = "";
  let depth = 0;
  for (let i = 0; i < rawActions.length; i += 1) {
    const ch = rawActions[i];
    if (ch === "(") {
      depth += 1;
      buf += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (ch === "," && depth === 0) {
      const trimmed = buf.trim();
      if (trimmed) out.push(trimmed);
      buf = "";
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail) out.push(tail);
  return out;
}

function normToken(t: string): string {
  return t.replace(/\s+/g, "").toLowerCase();
}

function parseSingleToken(raw: string): RotationActionChip {
  const trimmed = raw.trim();
  const compact = normToken(trimmed);

  if (compact === "e" || compact === "skill") {
    return { id: nextUid("act"), kind: "e" };
  }
  if (compact === "e(hold)" || compact === "skill(hold)") {
    return { id: nextUid("act"), kind: "e_hold" };
  }
  if (compact === "q" || compact === "burst") {
    return { id: nextUid("act"), kind: "q" };
  }
  if (compact === "dash") {
    return { id: nextUid("act"), kind: "dash" };
  }
  if (compact === "jump") {
    return { id: nextUid("act"), kind: "jump" };
  }
  if (compact === "check") {
    return { id: nextUid("act"), kind: "check" };
  }
  if (compact === "ready") {
    return { id: nextUid("act"), kind: "ready" };
  }

  const attackMatch = /^attack(?:\(([^)]*)\))?$/i.exec(compact);
  if (attackMatch) {
    return { id: nextUid("act"), kind: "attack", duration: attackMatch[1] ?? "2" };
  }

  const chargeMatch = /^charge(?:\(([^)]*)\))?$/i.exec(compact);
  if (chargeMatch) {
    return { id: nextUid("act"), kind: "charge", duration: chargeMatch[1] ?? "2" };
  }

  const waitMatch = /^wait\(([^)]+)\)$/i.exec(compact);
  if (waitMatch) {
    return { id: nextUid("act"), kind: "wait", duration: waitMatch[1] };
  }

  const moveMatch = /^([wasd])\(([^)]+)\)$/i.exec(compact);
  if (moveMatch) {
    return {
      id: nextUid("act"),
      kind: "move",
      direction: moveMatch[1].toLowerCase() as MoveDirection,
      duration: moveMatch[2],
    };
  }

  return { id: nextUid("act"), kind: "custom", customText: trimmed };
}

function parseActionChips(rawActions: string): RotationActionChip[] {
  const tokens = splitActionTokens(rawActions);
  const chips: RotationActionChip[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    // Collapse canonical Safe Burst macro sequence into a single visual chip
    if (
      i + 3 < tokens.length &&
      normToken(tokens[i]) === "keypress(q)" &&
      normToken(tokens[i + 1]) === "wait(0.1)" &&
      normToken(tokens[i + 2]) === "keypress(q)" &&
      normToken(tokens[i + 3]) === "ready"
    ) {
      chips.push({ id: nextUid("act"), kind: "safe_burst" });
      i += 3;
      continue;
    }
    chips.push(parseSingleToken(tokens[i]));
  }
  return chips;
}

function serializeActionChip(chip: RotationActionChip): string {
  switch (chip.kind) {
    case "e":
      return "e";
    case "e_hold":
      return "e(hold)";
    case "q":
      return "q";
    case "safe_burst":
      return "keypress(q), wait(0.1), keypress(q), ready";
    case "attack": {
      const d = (chip.duration ?? "").trim();
      return d ? `attack(${d})` : "attack";
    }
    case "charge": {
      const d = (chip.duration ?? "").trim();
      return d ? `charge(${d})` : "charge";
    }
    case "dash":
      return "dash";
    case "jump":
      return "jump";
    case "wait": {
      const d = (chip.duration ?? "").trim() || "0.5";
      return `wait(${d})`;
    }
    case "move": {
      const dir = chip.direction ?? "w";
      const d = (chip.duration ?? "").trim() || "0.5";
      return `${dir}(${d})`;
    }
    case "check":
      return "check";
    case "ready":
      return "ready";
    case "custom":
      return (chip.customText ?? "").trim();
  }
}

function parseBetterGiScript(rawText: string): {
  headerComments: string[];
  steps: RotationStep[];
} {
  const headerComments: string[] = [];
  const steps: RotationStep[] = [];
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  let seenStep = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("//") || trimmed.startsWith("#")) {
      if (!seenStep) headerComments.push(trimmed);
      continue;
    }

    const commentIdx = trimmed.indexOf("//");
    const body = (commentIdx >= 0 ? trimmed.slice(0, commentIdx) : trimmed).trim();
    const comment = commentIdx >= 0 ? trimmed.slice(commentIdx + 2).trim() : undefined;
    if (!body) continue;

    const firstSpace = body.search(/\s/);
    if (firstSpace < 0) continue;

    const charToken = body.slice(0, firstSpace).replace(/[,;:]+$/, "").trim();
    const rest = body.slice(firstSpace).trim();
    if (!charToken || !rest) continue;

    const chips = parseActionChips(rest);
    if (chips.length === 0) continue;

    seenStep = true;
    steps.push({
      id: nextUid("step"),
      character: charToken,
      actions: chips,
      comment: comment || undefined,
    });
  }

  return { headerComments, steps };
}

function serializeBetterGiScript(
  steps: RotationStep[],
  headerComments: string[] = []
): string {
  const out: string[] = [...headerComments];
  for (const step of steps) {
    const ch = step.character.trim();
    if (!ch) continue;
    const serialized = step.actions
      .map(serializeActionChip)
      .filter((t) => t.length > 0);
    if (serialized.length === 0) continue;
    const suffix = step.comment?.trim() ? ` // ${step.comment.trim()}` : "";
    out.push(`${ch} ${serialized.join(",")}${suffix}`);
  }
  return out.join("\n");
}

function validateBetterGiScript(
  rawText: string,
  avatars: BetterGiAvatarInfo[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byCanonical = new Map<string, BetterGiAvatarInfo>();
  const byAliasOrEn = new Map<string, BetterGiAvatarInfo>();

  for (const av of avatars) {
    byCanonical.set(av.name, av);
    if (av.name_en.trim()) {
      byAliasOrEn.set(av.name_en.trim().toLowerCase(), av);
    }
    for (const al of av.aliases) {
      const clean = al.trim().toLowerCase();
      if (clean) byAliasOrEn.set(clean, av);
    }
  }

  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  lines.forEach((rawLine, idx) => {
    const lineNo = idx + 1;
    const stripped = rawLine.split("//")[0]?.trim() ?? "";
    if (!stripped || stripped.startsWith("#")) return;

    const firstSpace = stripped.search(/\s/);
    if (firstSpace < 0) {
      const lower = stripped.toLowerCase();
      if (!ACTION_KEYWORDS.has(lower) && !stripped.includes("(")) {
        issues.push({
          line: lineNo,
          severity: "warning",
          title: `Line ${lineNo}: Missing actions after "${stripped}"`,
          detail: "Each rotation line needs a character name followed by comma-separated actions (e.g. 芙宁娜 e,q).",
        });
      }
      return;
    }

    const firstToken = stripped.slice(0, firstSpace).replace(/[,;:]+$/, "").trim();
    const rest = stripped.slice(firstSpace).trim();
    const lowerFirst = firstToken.toLowerCase();

    if (
      avatars.length > 0 &&
      firstToken &&
      !firstToken.includes("(") &&
      !ACTION_KEYWORDS.has(lowerFirst)
    ) {
      if (!byCanonical.has(firstToken)) {
        const aliasHit = byAliasOrEn.get(lowerFirst);
        if (aliasHit) {
          issues.push({
            line: lineNo,
            severity: "info",
            title: `Line ${lineNo}: "${firstToken}" matches alias for ${aliasHit.name_en || aliasHit.name}`,
            detail: `Prefer canonical Simplified Chinese name "${aliasHit.name}" for reliable BetterGI recognition.`,
          });
        } else {
          issues.push({
            line: lineNo,
            severity: "warning",
            title: `Line ${lineNo}: Unrecognized character "${firstToken}"`,
            detail: "Not found in BetterGI combat_avatar.json. Check spelling or pick the character from the Visual Builder.",
          });
        }
      }
    }

    const actionTokens = splitActionTokens(rest);
    let hasMacro = false;
    let hasCombatConfirm = false;
    for (const tok of actionTokens) {
      const base = tok.trim().split("(")[0]?.trim().toLowerCase() ?? "";
      if (!base) continue;
      if (MACRO_ONLY_COMMANDS.has(base)) hasMacro = true;
      if (COMBAT_CONFIRM_COMMANDS.has(base)) hasCombatConfirm = true;
    }

    if (hasMacro && !hasCombatConfirm) {
      issues.push({
        line: lineNo,
        severity: "warning",
        title: `Line ${lineNo} (${firstToken}): Macro-only line without switch confirmation`,
        detail:
          "Lines containing only keydown/keypress/click/wait do not trigger BetterGI's character-switch verification. Pair them with a combat action (e, q, attack, charge, dash, jump) or append ready.",
      });
    }
  });

  return issues;
}

/* ===========================
   ACTION PALETTE DEFINITIONS
=========================== */

interface PaletteActionDef {
  kind: ActionChipKind;
  label: string;
  short: string;
  tone: string;
  create: () => RotationActionChip;
}

const ACTION_PALETTE: PaletteActionDef[] = [
  {
    kind: "e",
    label: "Skill (e)",
    short: "E",
    tone: "text-[var(--gi-anemo)] border-[var(--gi-anemo)]/30 bg-[var(--gi-anemo)]/10",
    create: () => ({ id: nextUid("act"), kind: "e" }),
  },
  {
    kind: "e_hold",
    label: "Hold Skill (e(hold))",
    short: "E(hold)",
    tone: "text-[var(--gi-geo)] border-[var(--gi-geo)]/30 bg-[var(--gi-geo)]/10",
    create: () => ({ id: nextUid("act"), kind: "e_hold" }),
  },
  {
    kind: "q",
    label: "Burst (q)",
    short: "Q",
    tone: "text-[var(--gi-electro)] border-[var(--gi-electro)]/30 bg-[var(--gi-electro)]/10",
    create: () => ({ id: nextUid("act"), kind: "q" }),
  },
  {
    kind: "safe_burst",
    label: "Safe Burst",
    short: "Safe Q",
    tone: "text-[var(--gi-pyro)] border-[var(--gi-pyro)]/30 bg-[var(--gi-pyro)]/10",
    create: () => ({ id: nextUid("act"), kind: "safe_burst" }),
  },
  {
    kind: "attack",
    label: "Attack(s)",
    short: "ATK",
    tone: "text-[var(--gi-hydro)] border-[var(--gi-hydro)]/30 bg-[var(--gi-hydro)]/10",
    create: () => ({ id: nextUid("act"), kind: "attack", duration: "2" }),
  },
  {
    kind: "charge",
    label: "Charge(s)",
    short: "CA",
    tone: "text-[var(--gi-hydro)] border-[var(--gi-hydro)]/30 bg-[var(--gi-hydro)]/10",
    create: () => ({ id: nextUid("act"), kind: "charge", duration: "2" }),
  },
  {
    kind: "dash",
    label: "Dash",
    short: "Dash",
    tone: "text-[var(--text-secondary)] border-white/[0.12] bg-white/[0.04]",
    create: () => ({ id: nextUid("act"), kind: "dash" }),
  },
  {
    kind: "jump",
    label: "Jump",
    short: "Jump",
    tone: "text-[var(--text-secondary)] border-white/[0.12] bg-white/[0.04]",
    create: () => ({ id: nextUid("act"), kind: "jump" }),
  },
  {
    kind: "wait",
    label: "Wait(s)",
    short: "Wait",
    tone: "text-[var(--text-muted)] border-white/[0.1] bg-white/[0.03]",
    create: () => ({ id: nextUid("act"), kind: "wait", duration: "0.5" }),
  },
  {
    kind: "move",
    label: "Move W/A/S/D(s)",
    short: "Move",
    tone: "text-[var(--gi-dendro)] border-[var(--gi-dendro)]/30 bg-[var(--gi-dendro)]/10",
    create: () => ({ id: nextUid("act"), kind: "move", direction: "w", duration: "0.5" }),
  },
  {
    kind: "check",
    label: "Check End (check)",
    short: "Check",
    tone: "text-[var(--gi-cryo)] border-[var(--gi-cryo)]/30 bg-[var(--gi-cryo)]/10",
    create: () => ({ id: nextUid("act"), kind: "check" }),
  },
  {
    kind: "ready",
    label: "Ready (ready)",
    short: "Ready",
    tone: "text-[var(--gi-cryo)] border-[var(--gi-cryo)]/30 bg-[var(--gi-cryo)]/10",
    create: () => ({ id: nextUid("act"), kind: "ready" }),
  },
  {
    kind: "custom",
    label: "Custom token",
    short: "Custom",
    tone: "text-[var(--text-secondary)] border-white/[0.14] bg-[var(--bg-sidebar)]",
    create: () => ({ id: nextUid("act"), kind: "custom", customText: "click(middle)" }),
  },
];

const ACTION_TONE_BY_KIND = new Map(ACTION_PALETTE.map((a) => [a.kind, a.tone]));

/* ===========================
   AVATAR SEARCH PICKER
=========================== */

function AvatarPicker({
  avatars,
  value,
  teamAvatars,
  placeholder,
  disabled,
  compact = false,
  onSelect,
  onClear,
}: {
  avatars: BetterGiAvatarInfo[];
  value: string;
  teamAvatars?: BetterGiAvatarInfo[];
  placeholder: string;
  disabled?: boolean;
  compact?: boolean;
  onSelect: (canonicalCnName: string) => void;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedAvatar = useMemo(
    () => avatars.find((a) => a.name === value) ?? null,
    [avatars, value]
  );

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return avatars.slice(0, 60);
    return avatars
      .filter((a) => {
        if (a.name.toLowerCase().includes(q)) return true;
        if (a.name_en.toLowerCase().includes(q)) return true;
        if (a.elemental_type.toLowerCase().includes(q)) return true;
        if (getElementMeta(a.elemental_type).label.toLowerCase().includes(q)) return true;
        return a.aliases.some((al) => al.toLowerCase().includes(q));
      })
      .slice(0, 60);
  }, [avatars, query]);

  const elem = selectedAvatar ? getElementMeta(selectedAvatar.elemental_type) : null;

  return (
    <div ref={wrapRef} className="relative min-w-0">
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setQuery("");
            setOpen((o) => !o);
          }}
          className={cn(
            "btn-press flex w-full items-center justify-between gap-2 rounded-lg border text-left transition-colors duration-150 disabled:opacity-50",
            compact ? "h-8 px-2.5" : "min-h-[44px] px-2.5 py-1.5",
            open
              ? "border-[var(--border-strong)] bg-[var(--bg-elevated)]"
              : "border-[var(--border-hairline)] bg-[var(--bg-sidebar)] hover:border-[var(--border-strong)]"
          )}
        >
          <div className="min-w-0 flex-1">
            {value ? (
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: elem?.color ?? "var(--text-subtle)" }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                      {selectedAvatar?.name_en || value}
                    </span>
                    {selectedAvatar?.name_en && (
                      <span className="shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                        {selectedAvatar.name}
                      </span>
                    )}
                  </div>
                  {!compact && selectedAvatar && (
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-subtle)] tabular-nums-ui">
                      <span style={{ color: elem?.color }}>{elem?.label}</span>
                      <span>·</span>
                      <span>E {formatCd(selectedAvatar.skill_cd)}</span>
                      <span>Q {formatCd(selectedAvatar.burst_cd)}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <span className="text-[11.5px] text-[var(--text-subtle)] truncate block">
                {placeholder}
              </span>
            )}
          </div>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] transition-transform duration-150",
              open ? "rotate-180" : ""
            )}
          />
        </button>

        {onClear && value && !disabled && (
          <button
            type="button"
            title="Clear slot"
            onClick={onClear}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] text-[var(--text-subtle)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: gentleEase }}
            className="absolute left-0 top-full z-40 mt-1.5 w-[290px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-[var(--shadow-popover)]"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/80 px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim()) {
                    e.preventDefault();
                    const first = filtered[0];
                    if (first) {
                      onSelect(first.name);
                    } else {
                      onSelect(query.trim());
                    }
                    setOpen(false);
                  }
                }}
                placeholder="Search EN, CN, alias, or element..."
                className="w-full bg-transparent text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="text-[var(--text-subtle)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {teamAvatars && teamAvatars.length > 0 && !query.trim() && (
              <div className="border-b border-[var(--border-hairline)] px-2 py-1.5">
                <div className="px-1 pb-1 text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-subtle)]">
                  Team Quick-Bar
                </div>
                <div className="flex flex-wrap gap-1">
                  {teamAvatars.map((av) => {
                    const em = getElementMeta(av.elemental_type);
                    return (
                      <button
                        key={av.name}
                        type="button"
                        onClick={() => {
                          onSelect(av.name);
                          setOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]"
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: em.color }}
                        />
                        <span>{av.name_en || av.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="max-h-[250px] overflow-y-auto p-1.5 space-y-0.5">
              {filtered.map((av) => {
                const em = getElementMeta(av.elemental_type);
                const isSelected = av.name === value;
                return (
                  <button
                    key={`${av.id}_${av.name}`}
                    type="button"
                    onClick={() => {
                      onSelect(av.name);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                      isSelected
                        ? "bg-white/[0.08] text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                          style={{
                            color: em.color,
                            backgroundColor: `color-mix(in srgb, ${em.color} 14%, transparent)`,
                          }}
                        >
                          {em.label}
                        </span>
                        <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                          {av.name_en || av.name}
                        </span>
                        <span className="shrink-0 text-[11px] text-[var(--text-subtle)]">
                          {av.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[10px] text-[var(--text-subtle)] tabular-nums-ui">
                        <span>E {formatCd(av.skill_cd)}</span>
                        {av.skill_hold_cd > 0 && av.skill_hold_cd !== av.skill_cd && (
                          <span>Hold {formatCd(av.skill_hold_cd)}</span>
                        )}
                        <span>Q {formatCd(av.burst_cd)}</span>
                      </div>
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--tone-info)]" />}
                  </button>
                );
              })}

              {filtered.length === 0 && (
                <div className="px-2.5 py-3 text-center">
                  <div className="text-[11.5px] text-[var(--text-muted)]">
                    {avatars.length === 0
                      ? "BetterGI combat_avatar.json not loaded"
                      : "No matching character found"}
                  </div>
                  {query.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(query.trim());
                        setOpen(false);
                      }}
                      className="mt-2 inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Use &ldquo;{query.trim()}&rdquo;</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ===========================
   MAIN COMPONENT
=========================== */

export function GenshinCombatRotationEditor({
  activeStrategy,
  onSelectStrategy,
  disabled = false,
  onStrategiesChanged,
}: GenshinCombatRotationEditorProps) {
  const effectiveActive = activeStrategy.trim() || BETTERGI_AUTO_STRATEGY;

  const [avatars, setAvatars] = useState<BetterGiAvatarInfo[]>([]);
  const [strategies, setStrategies] = useState<BetterGiStrategySummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingScript, setLoadingScript] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Selected / edited script state
  const [selectedName, setSelectedName] = useState<string>(effectiveActive);
  const [isNewDraft, setIsNewDraft] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [mode, setMode] = useState<EditorMode>("visual");
  const [rawText, setRawText] = useState("");
  const [loadedRawText, setLoadedRawText] = useState("");
  const [headerComments, setHeaderComments] = useState<string[]>([]);
  const [steps, setSteps] = useState<RotationStep[]>([]);
  const [teamSlots, setTeamSlots] = useState<Array<string | null>>([
    null,
    null,
    null,
    null,
  ]);
  const [showPreview, setShowPreview] = useState(false);
  const [expandedPaletteStepId, setExpandedPaletteStepId] = useState<string | null>(null);

  // Inline create / duplicate / delete confirmation state
  const [inlinePrompt, setInlinePrompt] = useState<null | {
    kind: "new" | "duplicate";
    name: string;
  }>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadGenRef = useRef(0);
  const mountedRef = useRef(true);

  const avatarByName = useMemo(
    () => new Map(avatars.map((a) => [a.name, a])),
    [avatars]
  );

  const teamAvatars = useMemo(
    () =>
      teamSlots
        .filter((s): s is string => Boolean(s))
        .map((cnName) => avatarByName.get(cnName))
        .filter((a): a is BetterGiAvatarInfo => Boolean(a)),
    [teamSlots, avatarByName]
  );

  // Initial load: avatars + strategy catalog
  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    setLoadingList(true);
    Promise.all([
      listBetterGiAvatars().catch(() => [] as BetterGiAvatarInfo[]),
      listBetterGiCombatStrategies().catch(() => [] as BetterGiStrategySummary[]),
    ])
      .then(([avList, stratList]) => {
        if (!active) return;
        setAvatars(avList);
        setStrategies(stratList);
        onStrategiesChanged?.(stratList);
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [onStrategiesChanged]);

  // Sync external activeStrategy changes when not editing an unsaved new draft
  useEffect(() => {
    if (isNewDraft) return;
    setSelectedName(effectiveActive);
  }, [effectiveActive, isNewDraft]);

  const hydrateFromRaw = useCallback((text: string) => {
    const parsed = parseBetterGiScript(text);
    setHeaderComments(parsed.headerComments);
    setSteps(parsed.steps);
    setRawText(text);
    setLoadedRawText(text);

    // Seed Team Quick-Bar with up to 4 unique characters from the loaded script
    const uniqueChars: string[] = [];
    for (const st of parsed.steps) {
      if (st.character && !uniqueChars.includes(st.character)) {
        uniqueChars.push(st.character);
        if (uniqueChars.length === 4) break;
      }
    }
    setTeamSlots([
      uniqueChars[0] ?? null,
      uniqueChars[1] ?? null,
      uniqueChars[2] ?? null,
      uniqueChars[3] ?? null,
    ]);
  }, []);

  // Load strategy content whenever selectedName changes (and isn't Auto or a brand-new draft)
  useEffect(() => {
    setConfirmDelete(false);
    setExpandedPaletteStepId(null);
    if (isNewDraft || selectedName === BETTERGI_AUTO_STRATEGY) {
      if (selectedName === BETTERGI_AUTO_STRATEGY) {
        setIsReadOnly(false);
      }
      return;
    }

    const gen = ++loadGenRef.current;
    setLoadingScript(true);
    loadBetterGiCombatStrategy(selectedName)
      .then((res) => {
        if (!mountedRef.current || loadGenRef.current !== gen) return;
        setIsReadOnly(res.is_readonly);
        hydrateFromRaw(res.raw_text);
      })
      .catch((err) => {
        if (!mountedRef.current || loadGenRef.current !== gen) return;
        const msg = typeof err === "string" ? err : "Could not load combat strategy.";
        halcyonToast.error("Failed to load rotation script", {
          category: "Combat",
          description: msg,
        });
        setIsReadOnly(false);
        hydrateFromRaw("");
      })
      .finally(() => {
        if (mountedRef.current && loadGenRef.current === gen) {
          setLoadingScript(false);
        }
      });
  }, [selectedName, isNewDraft, hydrateFromRaw]);

  const refreshStrategies = useCallback(async () => {
    try {
      const list = await listBetterGiCombatStrategies();
      if (!mountedRef.current) return;
      setStrategies(list);
      onStrategiesChanged?.(list);
    } catch {
      // Keep current list on transient read error
    }
  }, [onStrategiesChanged]);

  const applyStepsChange = useCallback(
    (updater: (prev: RotationStep[]) => RotationStep[]) => {
      setSteps((prev) => {
        const next = updater(prev);
        setRawText(serializeBetterGiScript(next, headerComments));
        return next;
      });
    },
    [headerComments]
  );

  const handleModeSwitch = (nextMode: EditorMode) => {
    if (nextMode === mode) return;
    if (nextMode === "visual") {
      const parsed = parseBetterGiScript(rawText);
      setHeaderComments(parsed.headerComments);
      setSteps(parsed.steps);
    } else if (steps.length > 0 && !isReadOnly) {
      // Raw text is already kept in sync on every visual change
      setRawText((prev) => prev || serializeBetterGiScript(steps, headerComments));
    }
    setMode(nextMode);
  };

  const handleSelectStrategyFromBar = (val: string) => {
    setInlinePrompt(null);
    setConfirmDelete(false);
    setIsNewDraft(false);
    setSelectedName(val);
    onSelectStrategy(val);
  };

  const validateNewName = (raw: string): string | null => {
    const clean = raw.trim().replace(/\.txt$/i, "");
    if (!clean) return "Enter a strategy name.";
    if (
      clean.includes("/") ||
      clean.includes("\\") ||
      clean.includes("..") ||
      /[<>:"|?*]/.test(clean)
    ) {
      return "Name cannot include path separators or special filename characters.";
    }
    if (clean === BETTERGI_AUTO_STRATEGY) {
      return "That name is reserved by BetterGI.";
    }
    return null;
  };

  const handleConfirmInlinePrompt = () => {
    if (!inlinePrompt) return;
    const err = validateNewName(inlinePrompt.name);
    if (err) {
      halcyonToast.error("Invalid strategy name", {
        category: "Combat",
        description: err,
      });
      return;
    }
    const clean = inlinePrompt.name.trim().replace(/\.txt$/i, "");
    if (inlinePrompt.kind === "new") {
      setIsNewDraft(true);
      setIsReadOnly(false);
      setSelectedName(clean);
      setHeaderComments([`// ${clean}`]);
      setSteps([]);
      setRawText(`// ${clean}\n`);
      setLoadedRawText("");
      setTeamSlots([null, null, null, null]);
      setMode("visual");
    } else {
      // Duplicate current script into an editable custom script
      setIsNewDraft(true);
      setIsReadOnly(false);
      setSelectedName(clean);
      setLoadedRawText("");
      // Keep current rawText / steps / teamSlots intact so user can tweak immediately
    }
    setInlinePrompt(null);
  };

  const handleSave = async (setActive: boolean) => {
    if (disabled || isReadOnly || selectedName === BETTERGI_AUTO_STRATEGY) return;
    const content = rawText.trim();
    if (!content) {
      halcyonToast.error("Rotation script is empty", {
        category: "Combat",
        description: "Add at least one rotation step before saving.",
      });
      return;
    }

    setSaving(true);
    try {
      const saved = await saveBetterGiCombatStrategy(selectedName, rawText, setActive);
      if (!mountedRef.current) return;
      setIsNewDraft(false);
      setIsReadOnly(false);
      setSelectedName(saved.name);
      setLoadedRawText(rawText);
      await refreshStrategies();
      if (setActive) {
        onSelectStrategy(saved.name);
      }
      halcyonToast.success(
        setActive ? `Saved & activated "${saved.name}"` : `Saved "${saved.name}"`,
        {
          category: "Combat",
          description: `${saved.characters.length} character(s) · ${saved.line_count} line(s)`,
        }
      );
    } catch (err) {
      const msg = typeof err === "string" ? err : "Failed to save combat strategy.";
      halcyonToast.error("Could not save rotation script", {
        category: "Combat",
        description: msg,
      });
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (
      disabled ||
      isReadOnly ||
      selectedName === BETTERGI_AUTO_STRATEGY ||
      selectedName === PROTECTED_DEFAULT_STRATEGY
    ) {
      return;
    }

    if (isNewDraft) {
      setIsNewDraft(false);
      setConfirmDelete(false);
      setSelectedName(effectiveActive);
      return;
    }

    setDeleting(true);
    try {
      await deleteBetterGiCombatStrategy(selectedName);
      if (!mountedRef.current) return;
      const deleted = selectedName;
      setConfirmDelete(false);
      await refreshStrategies();
      if (effectiveActive === deleted) {
        setSelectedName(BETTERGI_AUTO_STRATEGY);
        onSelectStrategy(BETTERGI_AUTO_STRATEGY);
      } else {
        setSelectedName(effectiveActive);
      }
      halcyonToast.success(`Deleted "${deleted}"`, {
        category: "Combat",
        description: "Removed strategy file from BetterGI User/AutoFight.",
      });
    } catch (err) {
      const msg = typeof err === "string" ? err : "Could not delete strategy.";
      halcyonToast.error("Failed to delete strategy", {
        category: "Combat",
        description: msg,
      });
    } finally {
      if (mountedRef.current) setDeleting(false);
    }
  };

  /* Quick-generate team templates */
  const generateFromTeam = (template: "standard" | "shield" | "carry") => {
    if (isReadOnly || disabled) return;
    const filled = teamSlots.filter((s): s is string => Boolean(s));
    if (filled.length === 0) {
      halcyonToast.info("Pick at least one character in the Team Quick-Bar first", {
        category: "Combat",
      });
      return;
    }

    const generated: RotationStep[] = filled.map((charName, index) => {
      const isFirst = index === 0;
      const isLast = index === filled.length - 1;

      if (template === "standard") {
        const actions: RotationActionChip[] = [
          { id: nextUid("act"), kind: "e" },
          { id: nextUid("act"), kind: "q" },
        ];
        if (isLast) {
          actions.push({ id: nextUid("act"), kind: "attack", duration: "2.5" });
        }
        return { id: nextUid("step"), character: charName, actions };
      }

      if (template === "shield") {
        if (isFirst) {
          return {
            id: nextUid("step"),
            character: charName,
            actions: [
              { id: nextUid("act"), kind: "e_hold" },
              { id: nextUid("act"), kind: "q" },
            ],
          };
        }
        const actions: RotationActionChip[] = [
          { id: nextUid("act"), kind: "e" },
          { id: nextUid("act"), kind: "q" },
        ];
        if (isLast) {
          actions.push({ id: nextUid("act"), kind: "attack", duration: "3" });
        }
        return { id: nextUid("step"), character: charName, actions };
      }

      // Carry NA/CA Loop: earlier slots buff/sub-DPS, final slot executes main carry loop
      if (!isLast) {
        return {
          id: nextUid("step"),
          character: charName,
          actions: [
            { id: nextUid("act"), kind: "e" },
            { id: nextUid("act"), kind: "q" },
          ],
        };
      }
      return {
        id: nextUid("step"),
        character: charName,
        actions: [
          { id: nextUid("act"), kind: "e" },
          { id: nextUid("act"), kind: "q" },
          { id: nextUid("act"), kind: "attack", duration: "2" },
          { id: nextUid("act"), kind: "charge", duration: "1.5" },
          { id: nextUid("act"), kind: "attack", duration: "2" },
          { id: nextUid("act"), kind: "dash" },
        ],
      };
    });

    applyStepsChange(() => generated);
  };

  /* Step mutations */
  const addStep = () => {
    if (isReadOnly || disabled) return;
    const filledTeam = teamSlots.filter((s): s is string => Boolean(s));
    const defaultChar =
      filledTeam[steps.length % Math.max(1, filledTeam.length)] ??
      avatars[0]?.name ??
      "";
    const newStep: RotationStep = {
      id: nextUid("step"),
      character: defaultChar,
      actions: [
        { id: nextUid("act"), kind: "e" },
        { id: nextUid("act"), kind: "q" },
      ],
    };
    applyStepsChange((prev) => [...prev, newStep]);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    if (isReadOnly || disabled) return;
    const target = index + delta;
    applyStepsChange((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateStep = (index: number) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) => {
      const src = prev[index];
      if (!src) return prev;
      const cloned: RotationStep = {
        ...src,
        id: nextUid("step"),
        actions: src.actions.map((a) => ({ ...a, id: nextUid("act") })),
      };
      const copy = [...prev];
      copy.splice(index + 1, 0, cloned);
      return copy;
    });
  };

  const removeStep = (index: number) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) => prev.filter((_, i) => i !== index));
  };

  const updateStepCharacter = (stepId: string, cnName: string) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) =>
      prev.map((st) => (st.id === stepId ? { ...st, character: cnName } : st))
    );
  };

  const appendActionToStep = (stepId: string, def: PaletteActionDef) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) =>
      prev.map((st) =>
        st.id === stepId ? { ...st, actions: [...st.actions, def.create()] } : st
      )
    );
  };

  const updateActionChip = (
    stepId: string,
    chipId: string,
    patch: Partial<RotationActionChip>
  ) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) =>
      prev.map((st) =>
        st.id === stepId
          ? {
              ...st,
              actions: st.actions.map((a) => (a.id === chipId ? { ...a, ...patch } : a)),
            }
          : st
      )
    );
  };

  const removeActionChip = (stepId: string, chipId: string) => {
    if (isReadOnly || disabled) return;
    applyStepsChange((prev) =>
      prev.map((st) =>
        st.id === stepId
          ? { ...st, actions: st.actions.filter((a) => a.id !== chipId) }
          : st
      )
    );
  };

  /* Strategy selector options */
  const strategyOptions: SelectOption[] = useMemo(() => {
    const opts: SelectOption[] = [
      {
        value: BETTERGI_AUTO_STRATEGY,
        label: "Auto-select by party",
        sublabel: "根据队伍自动选择 · Matches active party automatically",
      },
    ];

    for (const s of strategies) {
      const charCountLabel =
        s.characters.length === 1
          ? "1 char"
          : `${s.characters.length} chars`;
      const charPreview = s.characters
        .slice(0, 4)
        .map((c) => avatarByName.get(c)?.name_en || c)
        .join(", ");
      opts.push({
        value: s.name,
        label: s.name,
        sublabel: s.is_readonly
          ? `Read-only · ${charCountLabel}${charPreview ? ` · ${charPreview}` : ""}`
          : `${charCountLabel} · ${s.line_count} lines${charPreview ? ` · ${charPreview}` : ""}`,
        group: s.is_readonly ? "Community shares (read-only)" : "Custom strategies",
      });
    }

    if (
      selectedName !== BETTERGI_AUTO_STRATEGY &&
      !opts.some((o) => o.value === selectedName)
    ) {
      opts.push({
        value: selectedName,
        label: selectedName,
        sublabel: isNewDraft ? "Unsaved new rotation" : "Active strategy",
        group: "Custom strategies",
      });
    }

    return opts;
  }, [strategies, avatarByName, selectedName, isNewDraft]);

  const validationIssues = useMemo(
    () => validateBetterGiScript(rawText, avatars),
    [rawText, avatars]
  );

  const scriptDirty = isNewDraft || rawText !== loadedRawText;
  const isAutoSelected = !isNewDraft && selectedName === BETTERGI_AUTO_STRATEGY;
  const canDelete =
    !disabled &&
    !isAutoSelected &&
    !isReadOnly &&
    selectedName !== PROTECTED_DEFAULT_STRATEGY;
  const canDuplicate = !disabled && !isAutoSelected;

  const filledTeamCount = teamSlots.filter(Boolean).length;

  return (
    <section className="surface-card overflow-hidden rounded-xl border-white/[0.07]">
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/50 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[var(--bg-icon-well)] text-[var(--gi-anemo)]">
            <Swords className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[13.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
                Combat Rotation Builder
              </h3>
              {isReadOnly && (
                <span className="status-pill-subtle border-[var(--tone-warning)]/30 bg-[var(--tone-warning)]/10 text-[var(--tone-warning)]">
                  <Lock className="h-2.5 w-2.5" />
                  <span>Read-only share</span>
                </span>
              )}
              {isNewDraft && (
                <span className="status-pill-subtle border-[var(--tone-info)]/30 bg-[var(--tone-info)]/10 text-[var(--tone-info)]">
                  New draft
                </span>
              )}
              {!isNewDraft && selectedName === effectiveActive && (
                <span className="status-pill-subtle border-[var(--tone-success)]/30 bg-[var(--tone-success)]/10 text-[var(--tone-success)]">
                  Active
                </span>
              )}
            </div>
            <p className="m-0 text-[11.5px] text-[var(--text-muted)]">
              Build BetterGI AutoFight rotations visually or edit raw `.txt` scripts directly in `User/AutoFight/`.
            </p>
          </div>
        </div>

        {/* Strategy Bar Actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setConfirmDelete(false);
              setInlinePrompt({ kind: "new", name: "" });
            }}
            className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New rotation</span>
          </button>

          <button
            type="button"
            disabled={!canDuplicate}
            onClick={() => {
              setConfirmDelete(false);
              const base = selectedName.replace(/^群友分享\//, "");
              setInlinePrompt({ kind: "duplicate", name: `${base}_copy` });
            }}
            className={cn(
              "btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-40",
              isReadOnly
                ? "border-[var(--tone-info)]/35 bg-[var(--tone-info)]/12 text-[var(--tone-info)] hover:bg-[var(--tone-info)]/20"
                : "border-[var(--border-hairline)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            )}
          >
            <Copy className="h-3 w-3" />
            <span>{isReadOnly ? "Duplicate to edit" : "Duplicate"}</span>
          </button>

          {confirmDelete ? (
            <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2 py-1">
              <span className="text-[11px] font-medium text-[var(--danger-text)]">
                Delete?
              </span>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-[var(--danger-text)] hover:bg-white/[0.08]"
              >
                {deleting ? "..." : "Yes"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:bg-white/[0.06]"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!canDelete}
              title={
                selectedName === PROTECTED_DEFAULT_STRATEGY
                  ? "Default 万能战斗策略 cannot be deleted"
                  : isReadOnly
                  ? "Read-only community shares cannot be deleted"
                  : "Delete selected custom strategy"
              }
              onClick={() => setConfirmDelete(true)}
              className="btn-press inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-35"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Strategy Selector Strip */}
      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Active combat strategy
            </div>
            <div className="text-[11px] text-[var(--text-subtle)]">
              {loadingList
                ? "Scanning BetterGI User/AutoFight scripts..."
                : `${strategies.length} script${strategies.length === 1 ? "" : "s"} found · ${avatars.length} characters indexed`}
            </div>
          </div>

          <div className="w-full sm:w-[320px]">
            <HalcyonSelect
              value={selectedName}
              options={strategyOptions}
              searchable
              onChange={handleSelectStrategyFromBar}
              className="w-full sm:w-[320px]"
            />
          </div>
        </div>

        {/* Inline Name Prompt for New / Duplicate */}
        <AnimatePresence initial={false}>
          {inlinePrompt && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16, ease: gentleEase }}
              className="overflow-hidden"
            >
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-2">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  {inlinePrompt.kind === "new"
                    ? "New strategy name:"
                    : "Save duplicate as:"}
                </span>
                <input
                  type="text"
                  autoFocus
                  value={inlinePrompt.name}
                  onChange={(e) =>
                    setInlinePrompt({ ...inlinePrompt, name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleConfirmInlinePrompt();
                    } else if (e.key === "Escape") {
                      setInlinePrompt(null);
                    }
                  }}
                  placeholder="e.g. Neuvillette_Furina_Kazuha"
                  className="h-7 min-w-[180px] flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
                />
                <button
                  type="button"
                  onClick={handleConfirmInlinePrompt}
                  className="btn-press inline-flex h-7 items-center gap-1 rounded-md bg-[var(--btn-primary-bg)] px-2.5 text-[11.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)]"
                >
                  <Check className="h-3 w-3" />
                  <span>{inlinePrompt.kind === "new" ? "Create" : "Clone"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInlinePrompt(null)}
                  className="inline-flex h-7 items-center rounded-md border border-[var(--border-hairline)] px-2 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Body: Auto-select summary OR Two-Mode Editor */}
      {isAutoSelected ? (
        <div className="p-4 space-y-3">
          <div className="surface-strip rounded-lg px-3.5 py-3 text-[12px] leading-relaxed text-[var(--text-muted)]">
            <span className="font-medium text-[var(--text-primary)]">
              Auto-select by party (根据队伍自动选择)
            </span>{" "}
            is active. BetterGI scans your current 4-character party in-game and automatically picks the closest matching script from{" "}
            <span className="font-mono-tech text-[11px] text-[var(--text-secondary)]">
              User/AutoFight/
            </span>
            . Select any script above to inspect or edit it, or create a new custom rotation.
          </div>

          {strategies.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--text-subtle)]">
                Quick-open existing script
              </div>
              <div className="flex flex-wrap gap-1.5">
                {strategies.slice(0, 8).map((st) => (
                  <button
                    key={st.name}
                    type="button"
                    onClick={() => handleSelectStrategyFromBar(st.name)}
                    className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {st.is_readonly && <Lock className="h-2.5 w-2.5 text-[var(--tone-warning)]" />}
                    <span className="max-w-[180px] truncate">{st.name}</span>
                    <span className="text-[10px] text-[var(--text-subtle)] tabular-nums-ui">
                      {st.characters.length}c
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : loadingScript ? (
        <div className="flex items-center justify-center gap-2.5 py-10 text-[12px] text-[var(--text-muted)]">
          <PixelLoader variant="configuring" size={14} />
          <span>Loading rotation script...</span>
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {/* Read-only notice for 群友分享/* */}
          {isReadOnly && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--tone-warning)]/30 bg-[var(--tone-warning)]/10 px-3.5 py-2.5 text-[12px]">
              <div className="flex items-center gap-2 min-w-0 text-[var(--text-primary)]">
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--tone-warning)]" />
                <span>
                  <span className="font-medium text-[var(--tone-warning)]">
                    Read-only community script.
                  </span>{" "}
                  Duplicate it into your custom folder to modify steps or timing.
                </span>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  const base = selectedName.replace(/^群友分享\//, "");
                  setInlinePrompt({ kind: "duplicate", name: `${base}_custom` });
                }}
                className="btn-press shrink-0 rounded-md border border-[var(--tone-warning)]/40 bg-[var(--tone-warning)]/15 px-2.5 py-1 text-[11.5px] font-medium text-[var(--tone-warning)] hover:bg-[var(--tone-warning)]/25"
              >
                Duplicate to edit
              </button>
            </div>
          )}

          {/* Mode Toggle Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl<EditorMode>
              value={mode}
              onChange={handleModeSwitch}
              options={[
                { id: "visual", label: "Visual Rotation Builder", badge: String(steps.length) },
                {
                  id: "raw",
                  label: "Raw .txt",
                  badge: validationIssues.length > 0 ? String(validationIssues.length) : undefined,
                },
              ]}
            />

            <div className="flex items-center gap-2 text-[11px] text-[var(--text-subtle)] tabular-nums-ui">
              <span className="font-mono-tech truncate max-w-[220px]">
                {selectedName}.txt
              </span>
              {scriptDirty && !isReadOnly && (
                <span className="rounded-full bg-[var(--tone-info)]/15 px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-info)]">
                  Unsaved
                </span>
              )}
            </div>
          </div>

          {/* VISUAL MODE */}
          {mode === "visual" && (
            <div className="space-y-4">
              {/* 4-Slot Team Quick-Bar */}
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/70 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    <Users className="h-3.5 w-3.5 text-[var(--tone-info)]" />
                    <span>Team Quick-Bar</span>
                    <span className="text-[11px] font-normal text-[var(--text-subtle)]">
                      (optional · speeds up character picking & templates)
                    </span>
                  </div>

                  {/* Quick-Generate Templates */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isReadOnly || disabled || filledTeamCount === 0}
                      onClick={() => generateFromTeam("standard")}
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <Zap className="h-3 w-3 text-[var(--gi-electro)]" />
                      <span>Standard E → Q</span>
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || disabled || filledTeamCount === 0}
                      onClick={() => generateFromTeam("shield")}
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <Shield className="h-3 w-3 text-[var(--gi-geo)]" />
                      <span>Shield Hold E → Q</span>
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || disabled || filledTeamCount === 0}
                      onClick={() => generateFromTeam("carry")}
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-40"
                    >
                      <Swords className="h-3 w-3 text-[var(--gi-pyro)]" />
                      <span>Carry NA/CA Loop</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {[0, 1, 2, 3].map((slotIdx) => (
                    <div key={slotIdx} className="space-y-1">
                      <div className="text-[10px] font-medium uppercase tracking-[0.04em] text-[var(--text-subtle)]">
                        Slot {slotIdx + 1}
                      </div>
                      <AvatarPicker
                        avatars={avatars}
                        value={teamSlots[slotIdx] ?? ""}
                        placeholder={`Pick Slot ${slotIdx + 1}`}
                        disabled={isReadOnly || disabled}
                        onSelect={(cnName) =>
                          setTeamSlots((prev) =>
                            prev.map((v, i) => (i === slotIdx ? cnName : v))
                          )
                        }
                        onClear={() =>
                          setTeamSlots((prev) =>
                            prev.map((v, i) => (i === slotIdx ? null : v))
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Ordered Rotation Steps */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Rotation Steps ({steps.length})
                  </div>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={addStep}
                      className="btn-press inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add step</span>
                    </button>
                  )}
                </div>

                {steps.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/40 px-4 py-6 text-center">
                    <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      No rotation steps yet
                    </div>
                    <p className="mt-1 text-[11.5px] text-[var(--text-subtle)]">
                      Pick characters in the Team Quick-Bar above to auto-generate a rotation, or add steps manually.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {steps.map((step, stepIdx) => {
                      const av = avatarByName.get(step.character);
                      const em = av ? getElementMeta(av.elemental_type) : null;
                      const paletteOpen = expandedPaletteStepId === step.id;

                      return (
                        <div
                          key={step.id}
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 p-3 space-y-2.5"
                        >
                          {/* Step Top Row */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[var(--bg-surface)] text-[11px] font-semibold tabular-nums-ui"
                                style={{ color: em?.color ?? "var(--text-secondary)" }}
                              >
                                {stepIdx + 1}
                              </span>

                              <div className="w-full max-w-[240px]">
                                <AvatarPicker
                                  avatars={avatars}
                                  value={step.character}
                                  teamAvatars={teamAvatars}
                                  placeholder="Select character..."
                                  disabled={isReadOnly || disabled}
                                  compact
                                  onSelect={(cnName) => updateStepCharacter(step.id, cnName)}
                                />
                              </div>

                              {av && (
                                <span className="hidden sm:inline-flex items-center gap-1.5 text-[10.5px] text-[var(--text-subtle)] tabular-nums-ui">
                                  <span>E {formatCd(av.skill_cd)}</span>
                                  <span>·</span>
                                  <span>Q {formatCd(av.burst_cd)}</span>
                                </span>
                              )}
                            </div>

                            {!isReadOnly && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={disabled || stepIdx === 0}
                                  title="Move step up"
                                  onClick={() => moveStep(stepIdx, -1)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30"
                                >
                                  <ChevronDown className="h-3.5 w-3.5 rotate-180" />
                                </button>
                                <button
                                  type="button"
                                  disabled={disabled || stepIdx === steps.length - 1}
                                  title="Move step down"
                                  onClick={() => moveStep(stepIdx, 1)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={disabled}
                                  title="Duplicate step"
                                  onClick={() => duplicateStep(stepIdx)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-30"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={disabled}
                                  title="Remove step"
                                  onClick={() => removeStep(stepIdx)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] disabled:opacity-30"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Action Chips Sequence */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {step.actions.map((chip) => {
                              const tone =
                                ACTION_TONE_BY_KIND.get(chip.kind) ??
                                "text-[var(--text-secondary)] border-white/[0.1] bg-white/[0.04]";
                              return (
                                <div
                                  key={chip.id}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium",
                                    tone
                                  )}
                                >
                                  {chip.kind === "e" && <span>Skill (e)</span>}
                                  {chip.kind === "e_hold" && <span>Hold E</span>}
                                  {chip.kind === "q" && <span>Burst (q)</span>}
                                  {chip.kind === "safe_burst" && (
                                    <span title="keypress(q), wait(0.1), keypress(q), ready">
                                      Safe Burst
                                    </span>
                                  )}
                                  {chip.kind === "dash" && <span>Dash</span>}
                                  {chip.kind === "jump" && <span>Jump</span>}
                                  {chip.kind === "check" && <span>Check</span>}
                                  {chip.kind === "ready" && <span>Ready</span>}

                                  {(chip.kind === "attack" ||
                                    chip.kind === "charge" ||
                                    chip.kind === "wait") && (
                                    <>
                                      <span>
                                        {chip.kind === "attack"
                                          ? "Attack"
                                          : chip.kind === "charge"
                                          ? "Charge"
                                          : "Wait"}
                                      </span>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        disabled={isReadOnly || disabled}
                                        value={chip.duration ?? ""}
                                        onChange={(e) =>
                                          updateActionChip(step.id, chip.id, {
                                            duration: e.target.value,
                                          })
                                        }
                                        aria-label={`${chip.kind} seconds`}
                                        className="font-mono-tech h-5 w-11 rounded border border-white/[0.12] bg-[var(--bg-canvas)]/70 px-1 text-center text-[10.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                                      />
                                      <span className="text-[10px] opacity-75">s</span>
                                    </>
                                  )}

                                  {chip.kind === "move" && (
                                    <>
                                      <select
                                        disabled={isReadOnly || disabled}
                                        value={chip.direction ?? "w"}
                                        onChange={(e) =>
                                          updateActionChip(step.id, chip.id, {
                                            direction: e.target.value as MoveDirection,
                                          })
                                        }
                                        aria-label="Move direction"
                                        className="font-mono-tech h-5 rounded border border-white/[0.12] bg-[var(--bg-canvas)]/80 px-1 text-[10.5px] uppercase text-[var(--text-primary)] outline-none"
                                      >
                                        <option value="w">W</option>
                                        <option value="a">A</option>
                                        <option value="s">S</option>
                                        <option value="d">D</option>
                                      </select>
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        disabled={isReadOnly || disabled}
                                        value={chip.duration ?? "0.5"}
                                        onChange={(e) =>
                                          updateActionChip(step.id, chip.id, {
                                            duration: e.target.value,
                                          })
                                        }
                                        aria-label="Move seconds"
                                        className="font-mono-tech h-5 w-11 rounded border border-white/[0.12] bg-[var(--bg-canvas)]/70 px-1 text-center text-[10.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                                      />
                                      <span className="text-[10px] opacity-75">s</span>
                                    </>
                                  )}

                                  {chip.kind === "custom" && (
                                    <input
                                      type="text"
                                      disabled={isReadOnly || disabled}
                                      value={chip.customText ?? ""}
                                      onChange={(e) =>
                                        updateActionChip(step.id, chip.id, {
                                          customText: e.target.value,
                                        })
                                      }
                                      placeholder="token"
                                      aria-label="Custom BetterGI action token"
                                      className="font-mono-tech h-5 w-28 rounded border border-white/[0.12] bg-[var(--bg-canvas)]/70 px-1.5 text-[10.5px] text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
                                    />
                                  )}

                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      disabled={disabled}
                                      onClick={() => removeActionChip(step.id, chip.id)}
                                      className="ml-0.5 rounded p-0.5 opacity-65 transition-opacity hover:bg-white/[0.1] hover:opacity-100"
                                      title="Remove action"
                                    >
                                      <X className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </div>
                              );
                            })}

                            {!isReadOnly && (
                              <button
                                type="button"
                                disabled={disabled}
                                onClick={() =>
                                  setExpandedPaletteStepId((prev) =>
                                    prev === step.id ? null : step.id
                                  )
                                }
                                className={cn(
                                  "btn-press inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors",
                                  paletteOpen
                                    ? "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                    : "border-dashed border-[var(--border-strong)]/60 bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                )}
                              >
                                <Plus className="h-3 w-3" />
                                <span>Action</span>
                              </button>
                            )}
                          </div>

                          {/* Expandable Action Palette */}
                          <AnimatePresence initial={false}>
                            {paletteOpen && !isReadOnly && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={{ duration: 0.14, ease: gentleEase }}
                                className="overflow-hidden"
                              >
                                <div className="flex flex-wrap gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                                  {ACTION_PALETTE.map((def) => (
                                    <button
                                      key={def.kind}
                                      type="button"
                                      onClick={() => appendActionToStep(step.id, def)}
                                      className="btn-press rounded-md border border-white/[0.08] bg-[var(--bg-sidebar)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                                    >
                                      + {def.label}
                                    </button>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Collapsible Live Generated .txt Preview Strip */}
              <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/80">
                <button
                  type="button"
                  onClick={() => setShowPreview((p) => !p)}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[11.5px] text-[var(--text-secondary)] transition-colors hover:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]" />
                    <span className="font-medium">Generated BetterGI .txt preview</span>
                    <span className="text-[10.5px] text-[var(--text-subtle)] tabular-nums-ui">
                      · {rawText ? rawText.split(/\r?\n/).length : 0} lines
                    </span>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-3.5 w-3.5 text-[var(--text-subtle)] transition-transform duration-150",
                      showPreview ? "rotate-180" : ""
                    )}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {showPreview && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16, ease: gentleEase }}
                      className="overflow-hidden"
                    >
                      <pre className="font-mono-tech m-0 max-h-[200px] overflow-auto border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)] select-text">
                        {rawText || "// Add steps above to generate BetterGI script"}
                      </pre>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}

          {/* RAW .TXT MODE */}
          {mode === "raw" && (
            <div className="space-y-3">
              <textarea
                value={rawText}
                readOnly={isReadOnly || disabled}
                onChange={(e) => setRawText(e.target.value)}
                rows={12}
                spellCheck={false}
                placeholder={`// Example BetterGI combat rotation\n芙宁娜 e,q\n万叶 e(hold),q\n白术 e,q\n那维莱特 e,charge(3.5),q,charge(3.5)`}
                className={cn(
                  "font-mono-tech w-full resize-y rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 p-3 text-[12px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none select-text transition-colors focus:border-[var(--border-strong)]",
                  isReadOnly ? "opacity-80" : ""
                )}
              />

              {/* Inline Syntax & Switch-Confirmation Validation */}
              {validationIssues.length > 0 ? (
                <div className="space-y-1.5">
                  {validationIssues.slice(0, 6).map((issue, idx) => (
                    <div
                      key={`${issue.line}_${idx}`}
                      className={cn(
                        "flex items-start gap-2 rounded-lg border px-3 py-2 text-[11.5px] leading-relaxed",
                        issue.severity === "warning"
                          ? "border-[var(--tone-warning)]/30 bg-[var(--tone-warning)]/10 text-[var(--text-primary)]"
                          : "border-[var(--tone-info)]/25 bg-[var(--tone-info)]/10 text-[var(--text-secondary)]"
                      )}
                    >
                      {issue.severity === "warning" ? (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--tone-warning)]" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--tone-info)]" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium">{issue.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {issue.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                  {validationIssues.length > 6 && (
                    <div className="text-[11px] text-[var(--text-subtle)]">
                      +{validationIssues.length - 6} more hint(s)
                    </div>
                  )}
                </div>
              ) : (
                rawText.trim().length > 0 && (
                  <div className="flex items-center gap-2 rounded-lg border border-[var(--tone-success)]/25 bg-[var(--tone-success)]/10 px-3 py-2 text-[11.5px] text-[var(--tone-success)]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>All character names and action lines look valid for BetterGI.</span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Editor Footer: Save & Save + Activate */}
          {!isReadOnly && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3">
              <div className="text-[11px] text-[var(--text-subtle)]">
                Writes directly to{" "}
                <span className="font-mono-tech text-[var(--text-muted)]">
                  User/AutoFight/{selectedName}.txt
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={disabled || saving || !rawText.trim()}
                  onClick={() => handleSave(false)}
                  className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[var(--bg-elevated)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  {saving ? (
                    <PixelLoader variant="configuring" size={12} />
                  ) : (
                    <Save className="h-3 w-3" />
                  )}
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  disabled={disabled || saving || !rawText.trim()}
                  onClick={() => handleSave(true)}
                  className="btn-tactile btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] transition-colors hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
                >
                  {saving ? (
                    <PixelLoader variant="configuring" size={12} />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  <span>Save &amp; Activate</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
