import {
  isValidElement,
  useEffect,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  toast,
  useSonner,
  type Action,
  type ExternalToast,
  type ToastT,
} from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "../components/icons";
import { useVisualPrefs } from "./preferences";
import { cn } from "./utils";

/* ===========================
   TYPES & CONSTANTS
=========================== */

export type HalcyonToastKind = "success" | "error" | "info" | "warning";

export interface HalcyonToastAction {
  label: ReactNode;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

export interface HalcyonToastOptions {
  description?: ReactNode;
  category?: string;
  duration?: number;
  action?: HalcyonToastAction;
  /** When true, logs into the persistent Activity Log without showing a floating toast. */
  silent?: boolean;
  id?: string | number;
  onDismiss?: () => void;
  onAutoClose?: () => void;
}

export interface ActivityLogEntry {
  id: string;
  kind: HalcyonToastKind;
  title: string;
  description?: string;
  category: string;
  timestamp: string;
  read: boolean;
}

export interface ToastHistorySnapshot {
  entries: readonly ActivityLogEntry[];
  unreadCount: number;
  errorCount: number;
}

const ACTIVITY_LOG_STORAGE_KEY = "halcyon_activity_log_v1";
const MAX_ACTIVITY_LOG_ENTRIES = 100;

interface ToneMeta {
  accent: string;
  glow: string;
  badgeBg: string;
  badgeBorder: string;
  defaultDuration: number;
  defaultCategory: string;
}

export const HALCYON_TOAST_TONES: Record<HalcyonToastKind, ToneMeta> = {
  success: {
    accent: "#7fd19c",
    glow: "rgba(127, 209, 156, 0.085)",
    badgeBg: "rgba(127, 209, 156, 0.12)",
    badgeBorder: "rgba(127, 209, 156, 0.24)",
    defaultDuration: 4200,
    defaultCategory: "Done",
  },
  info: {
    accent: "#8fd3ff",
    glow: "rgba(143, 211, 255, 0.09)",
    badgeBg: "rgba(143, 211, 255, 0.12)",
    badgeBorder: "rgba(143, 211, 255, 0.24)",
    defaultDuration: 4400,
    defaultCategory: "Notice",
  },
  warning: {
    accent: "#e5bf6a",
    glow: "rgba(229, 191, 106, 0.095)",
    badgeBg: "rgba(229, 191, 106, 0.12)",
    badgeBorder: "rgba(229, 191, 106, 0.26)",
    defaultDuration: 5400,
    defaultCategory: "Heads up",
  },
  error: {
    accent: "#f29fa8",
    glow: "rgba(242, 159, 168, 0.1)",
    badgeBg: "rgba(242, 159, 168, 0.12)",
    badgeBorder: "rgba(242, 159, 168, 0.26)",
    defaultDuration: 6200,
    defaultCategory: "Error",
  },
};

/* ===========================
   TEXT & CATEGORY HELPERS
=========================== */

function formatEyebrowClock(input: string | Date): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return "--:--";
  const h = String(date.getHours()).padStart(2, "0");
  const m = String(date.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

function resolveLazyNode(node: (() => ReactNode) | ReactNode): ReactNode {
  if (typeof node === "function") {
    try {
      return node();
    } catch {
      return "";
    }
  }
  return node;
}

function extractPlainText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string") return node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    return node.map(extractPlainText).filter(Boolean).join(" ");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props?.children);
  }
  return "";
}

function inferToastCategory(
  title: string,
  description: string | undefined,
  kind: HalcyonToastKind
): string {
  const hay = `${title} ${description ?? ""}`.toLowerCase();

  if (
    /\b(schedule|task scheduler|manual runs|sign-in|daily start|reset)\b/.test(
      hay
    )
  ) {
    return "Schedule";
  }
  if (
    /\b(update|updated|updating|release|patch|version|installer|github|verify|verified|files|download|launcher)\b/.test(
      hay
    )
  ) {
    return "Updates";
  }
  if (/\b(clipboard|copied|copy|pasted|paste)\b/.test(hay)) {
    return "Clipboard";
  }
  if (/\b(discord|webhook|rich presence|rpc)\b/.test(hay)) {
    return "Discord";
  }
  if (/\b(routine|workflow|node|step)\b/.test(hay)) {
    return "Routines";
  }
  if (
    /\b(battle plan|friend code|hoyolab|profile|uid|redeem|pity|sign in|disconnect|account|cookie|token|maafgo)\b/.test(
      hay
    )
  ) {
    return "Profiles";
  }
  if (/\b(workspace|folder|path|migrat|backup|export|import)\b/.test(hay)) {
    return "Workspace";
  }
  if (/\b(config|configuration|setting|preference|shortcut|theme)\b/.test(hay)) {
    return "Settings";
  }
  if (/\b(dailies|daily run|bot|emulator|bettergi|march7th|onedragon)\b/.test(hay)) {
    return "Automation";
  }

  return HALCYON_TOAST_TONES[kind].defaultCategory;
}

function enrichLegacyToast(
  kind: HalcyonToastKind,
  rawTitle: ReactNode,
  rawDescription?: ReactNode
): {
  title: ReactNode;
  description?: ReactNode;
  category: string;
} {
  const titleText = extractPlainText(rawTitle).trim();
  const descText = extractPlainText(rawDescription).trim();

  if (!descText) {
    const normalized = titleText.toLowerCase();
    if (normalized === "set to manual runs") {
      return {
        title: "Schedule updated",
        description:
          "Switched to manual runs — Windows Task Scheduler trigger cleared.",
        category: "Schedule",
      };
    }
    if (normalized === "schedule updated in windows task scheduler") {
      return {
        title: "Schedule updated",
        description:
          "Windows Task Scheduler trigger saved and synced with Halcyon.",
        category: "Schedule",
      };
    }
    if (normalized === "pasted from clipboard") {
      return {
        title: "Clipboard pasted",
        description: "Inserted value from your system clipboard.",
        category: "Clipboard",
      };
    }
    if (normalized === "your clipboard is empty") {
      return {
        title: "Clipboard empty",
        description: "Copy the required value first, then try pasting again.",
        category: "Clipboard",
      };
    }
    if (normalized === "deleted battle plan") {
      return {
        title: "Battle plan deleted",
        description: "Removed the saved FGO battle plan from your library.",
        category: "Profiles",
      };
    }
    if (normalized === "could not check for updates") {
      return {
        title: "Update check failed",
        description:
          "Unable to reach GitHub Releases right now. Try again shortly.",
        category: "Updates",
      };
    }
  }

  return {
    title: rawTitle,
    description: rawDescription,
    category: inferToastCategory(titleText, descText || undefined, kind),
  };
}

function isSonnerActionObject(value: unknown): value is Action {
  return (
    typeof value === "object" &&
    value !== null &&
    "label" in value &&
    "onClick" in value &&
    typeof (value as Action).onClick === "function"
  );
}

/* ===========================
   PERSISTENT ACTIVITY LOG STORE
=========================== */

const logListeners = new Set<() => void>();
const bridgedSonnerIds = new Set<string | number>();
const syncedSonnerIds = new Set<string | number>();

function isValidKind(value: unknown): value is HalcyonToastKind {
  return (
    value === "success" ||
    value === "error" ||
    value === "info" ||
    value === "warning"
  );
}

function loadInitialActivityLog(): ActivityLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ACTIVITY_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: ActivityLogEntry[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const kind = item.kind;
      if (
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        item.title.trim().length > 0 &&
        isValidKind(kind) &&
        typeof item.timestamp === "string"
      ) {
        valid.push({
          id: item.id,
          kind,
          title: item.title,
          description:
            typeof item.description === "string" && item.description.trim()
              ? item.description
              : undefined,
          category:
            typeof item.category === "string" && item.category.trim()
              ? item.category
              : HALCYON_TOAST_TONES[kind].defaultCategory,
          timestamp: item.timestamp,
          read: Boolean(item.read),
        });
      }
      if (valid.length >= MAX_ACTIVITY_LOG_ENTRIES) break;
    }
    return valid;
  } catch {
    return [];
  }
}

let activityEntries: ActivityLogEntry[] = loadInitialActivityLog();
let cachedSnapshot: ToastHistorySnapshot = buildSnapshot(activityEntries);

function buildSnapshot(entries: ActivityLogEntry[]): ToastHistorySnapshot {
  let unreadCount = 0;
  let errorCount = 0;
  for (const e of entries) {
    if (!e.read) unreadCount += 1;
    if (e.kind === "error") errorCount += 1;
  }
  return { entries, unreadCount, errorCount };
}

function persistActivityLog(entries: ActivityLogEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      ACTIVITY_LOG_STORAGE_KEY,
      JSON.stringify(entries)
    );
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

function commitActivityEntries(next: ActivityLogEntry[]) {
  activityEntries = next.slice(0, MAX_ACTIVITY_LOG_ENTRIES);
  cachedSnapshot = buildSnapshot(activityEntries);
  persistActivityLog(activityEntries);
  for (const listener of logListeners) listener();
}

function subscribeActivityLog(listener: () => void) {
  logListeners.add(listener);
  return () => {
    logListeners.delete(listener);
  };
}

function getActivityLogSnapshot(): ToastHistorySnapshot {
  return cachedSnapshot;
}

let entrySeq = 0;

export function recordActivityLog(input: {
  kind: HalcyonToastKind;
  title: string;
  description?: string;
  category?: string;
  timestamp?: string;
  read?: boolean;
}): ActivityLogEntry {
  const title = input.title.trim() || HALCYON_TOAST_TONES[input.kind].defaultCategory;
  const description = input.description?.trim() || undefined;
  const category =
    input.category?.trim() || inferToastCategory(title, description, input.kind);
  const timestamp = input.timestamp ?? new Date().toISOString();

  // Dedupe identical back-to-back entries fired within 800ms
  const latest = activityEntries[0];
  if (
    latest &&
    latest.kind === input.kind &&
    latest.title === title &&
    latest.description === description &&
    latest.category === category
  ) {
    const delta = Math.abs(
      new Date(timestamp).getTime() - new Date(latest.timestamp).getTime()
    );
    if (Number.isFinite(delta) && delta < 800) {
      return latest;
    }
  }

  entrySeq += 1;
  const entry: ActivityLogEntry = {
    id: `act-${Date.now()}-${entrySeq}`,
    kind: input.kind,
    title,
    description,
    category,
    timestamp,
    read: input.read ?? false,
  };

  commitActivityEntries([entry, ...activityEntries]);
  return entry;
}

export function useToastHistory(): ToastHistorySnapshot {
  return useSyncExternalStore(
    subscribeActivityLog,
    getActivityLogSnapshot,
    getActivityLogSnapshot
  );
}

export function clearToastHistory(): void {
  if (activityEntries.length === 0) return;
  commitActivityEntries([]);
}

export function removeToastHistoryEntry(id: string): void {
  const next = activityEntries.filter((e) => e.id !== id);
  if (next.length === activityEntries.length) return;
  commitActivityEntries(next);
}

export function markAllToastHistoryRead(): void {
  if (cachedSnapshot.unreadCount === 0) return;
  commitActivityEntries(activityEntries.map((e) => (e.read ? e : { ...e, read: true })));
}

/* ===========================
   BESPOKE COZY DARK TOAST CARD
=========================== */

function ToastKindGlyph({
  kind,
  className,
}: {
  kind: HalcyonToastKind;
  className?: string;
}) {
  switch (kind) {
    case "success":
      return <CheckCircle2 className={className} />;
    case "warning":
      return <AlertTriangle className={className} />;
    case "error":
      return <XCircle className={className} />;
    default:
      return <Info className={className} />;
  }
}

interface HalcyonToastCardProps {
  toastId: string | number;
  kind: HalcyonToastKind;
  title: ReactNode;
  description?: ReactNode;
  category: string;
  clockLabel: string;
  duration: number;
  action?: HalcyonToastAction;
  onDismiss?: () => void;
}

function HalcyonToastCard({
  toastId,
  kind,
  title,
  description,
  category,
  clockLabel,
  duration,
  action,
  onDismiss,
}: HalcyonToastCardProps) {
  const { showDitherTextures, enableAnimations } = useVisualPrefs();
  const tone = HALCYON_TOAST_TONES[kind];
  const hasFiniteDuration = Number.isFinite(duration) && duration > 0;

  const handleDismiss = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    toast.dismiss(toastId);
    onDismiss?.();
  };

  const handleAction = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    action?.onClick(e);
    toast.dismiss(toastId);
  };

  return (
    <div
      role={kind === "error" || kind === "warning" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
      className={cn(
        "relative w-full overflow-hidden rounded-[13px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]/[0.96] text-[var(--text-primary)] select-none",
        "shadow-[inset_0_1px_0_var(--surface-highlight),0_16px_38px_-14px_rgba(2,4,10,0.84),0_2px_8px_rgba(2,4,10,0.44)]",
        showDitherTextures && "surface-dot-grid"
      )}
    >
      {/* Subtle mineral corner wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 52% 90% at 0% 22%, ${tone.glow}, transparent 72%)`,
        }}
      />

      <div className="relative z-10 flex items-start gap-2.5 px-3.5 py-3">
        {/* Clean borderless mineral icon glyph */}
        <div
          aria-hidden="true"
          className="mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full"
          style={{
            backgroundColor: tone.badgeBg,
            color: tone.accent,
          }}
        >
          <ToastKindGlyph kind={kind} className="h-3.5 w-3.5" />
        </div>

        {/* Eyebrow + Title + Description + Action */}
        <div className="min-w-0 flex-1 pr-1">
          <div className="flex items-center justify-between gap-2">
            <div className="tabular-nums-ui flex min-w-0 items-center gap-1.5 text-[10.5px] font-medium tracking-[0.02em]">
              <span className="truncate" style={{ color: tone.accent }}>
                {category}
              </span>
              <span aria-hidden="true" className="text-[var(--text-subtle)]/65">
                ·
              </span>
              <span className="shrink-0 text-[var(--text-subtle)]">
                {clockLabel}
              </span>
            </div>

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleDismiss}
              aria-label="Dismiss notification"
              className="btn-press -mr-1 -mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--text-subtle)] transition-colors hover:bg-white/[0.07] hover:text-[var(--text-primary)]"
            >
              <X className="pointer-events-none h-3 w-3" />
            </button>
          </div>

          <div className="mt-0.5 text-[13px] font-medium leading-[1.32] tracking-[-0.01em] text-[var(--text-primary)]">
            {title}
          </div>

          {description !== undefined && description !== null && description !== "" && (
            <div className="mt-1 line-clamp-3 text-[11.5px] leading-[1.46] text-[var(--text-muted)]">
              {description}
            </div>
          )}

          {action && (
            <div className="mt-2">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={handleAction}
                className="btn-press inline-flex h-6 items-center rounded-md border border-white/[0.09] bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-white/[0.16] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {action.label}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Whisper-thin inset countdown hairline (clear of rounded card corners) */}
      {hasFiniteDuration && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[3px] left-3.5 right-3.5 h-[1.5px] overflow-hidden rounded-full bg-white/[0.04]"
        >
          <div
            className={cn(
              "h-full w-full origin-left",
              enableAnimations ? "halcyon-toast-progress-bar" : "opacity-35"
            )}
            style={
              {
                backgroundColor: tone.accent,
                opacity: enableAnimations ? 0.65 : 0.35,
                "--toast-duration": `${duration}ms`,
              } as CSSProperties
            }
          />
        </div>
      )}
    </div>
  );
}

/* ===========================
   UNIFIED HALCYON TOAST API
=========================== */

function trackBridgedId(id: string | number) {
  bridgedSonnerIds.add(id);
  if (bridgedSonnerIds.size > 250) {
    const oldest = bridgedSonnerIds.values().next().value;
    if (oldest !== undefined) bridgedSonnerIds.delete(oldest);
  }
}

function showHalcyonToast(
  kind: HalcyonToastKind,
  title: ReactNode,
  options: HalcyonToastOptions = {}
): string | number | undefined {
  const tone = HALCYON_TOAST_TONES[kind];
  const now = new Date();
  const titleText = extractPlainText(title).trim();
  const descText = extractPlainText(options.description).trim() || undefined;
  const category =
    options.category?.trim() || inferToastCategory(titleText, descText, kind);
  const duration = options.duration ?? tone.defaultDuration;

  recordActivityLog({
    kind,
    title: titleText || tone.defaultCategory,
    description: descText,
    category,
    timestamp: now.toISOString(),
  });

  if (options.silent) {
    return undefined;
  }

  const clockLabel = formatEyebrowClock(now);
  const toastId = toast.custom(
    (id) => (
      <HalcyonToastCard
        toastId={id}
        kind={kind}
        title={title}
        description={options.description}
        category={category}
        clockLabel={clockLabel}
        duration={duration}
        action={options.action}
        onDismiss={options.onDismiss}
      />
    ),
    {
      id: options.id,
      duration,
      className: "halcyon-toast-shell",
      closeButton: false,
      onDismiss: options.onDismiss ? () => options.onDismiss?.() : undefined,
      onAutoClose: options.onAutoClose
        ? () => options.onAutoClose?.()
        : undefined,
    }
  );

  trackBridgedId(toastId);
  return toastId;
}

export const halcyonToast = {
  success: (title: ReactNode, options?: HalcyonToastOptions) =>
    showHalcyonToast("success", title, options),
  error: (title: ReactNode, options?: HalcyonToastOptions) =>
    showHalcyonToast("error", title, options),
  info: (title: ReactNode, options?: HalcyonToastOptions) =>
    showHalcyonToast("info", title, options),
  warning: (title: ReactNode, options?: HalcyonToastOptions) =>
    showHalcyonToast("warning", title, options),
  dismiss: (id?: string | number) => toast.dismiss(id),
  custom: toast.custom,
};

/* ===========================
   SONNER BRIDGE & HISTORY SYNC
=========================== */

let sonnerBridgeInstalled = false;

function mapExternalToastOptions(
  data?: ExternalToast
): Pick<
  HalcyonToastOptions,
  "description" | "duration" | "action" | "id" | "onDismiss" | "onAutoClose"
> {
  if (!data) return {};
  const action = isSonnerActionObject(data.action)
    ? { label: data.action.label, onClick: data.action.onClick }
    : undefined;
  return {
    description: resolveLazyNode(data.description),
    duration: data.duration,
    action,
    id: data.id,
    onDismiss: data.onDismiss ? () => data.onDismiss?.({} as ToastT) : undefined,
    onAutoClose: data.onAutoClose
      ? () => data.onAutoClose?.({} as ToastT)
      : undefined,
  };
}

/**
 * Bridges legacy `toast.success/error/info/warning/message(...)` calls across the app
 * into Halcyon's bespoke Cozy Dark editorial toast card and persistent Activity Log.
 */
export function installSonnerBridge(): void {
  if (sonnerBridgeInstalled) return;
  sonnerBridgeInstalled = true;

  const makeBridged =
    (kind: HalcyonToastKind) =>
    (message: (() => ReactNode) | ReactNode, data?: ExternalToast) => {
      const resolvedTitle = resolveLazyNode(message);
      const mapped = mapExternalToastOptions(data);
      const enriched = enrichLegacyToast(kind, resolvedTitle, mapped.description);
      const id = showHalcyonToast(kind, enriched.title, {
        ...mapped,
        description: enriched.description,
        category: enriched.category,
      });
      return id ?? mapped.id ?? "";
    };

  try {
    const mutableToast = toast as unknown as Record<string, unknown>;
    mutableToast.success = makeBridged("success");
    mutableToast.error = makeBridged("error");
    mutableToast.info = makeBridged("info");
    mutableToast.warning = makeBridged("warning");
    mutableToast.message = makeBridged("info");
  } catch {
    // Fallback gracefully if Sonner's toast object is ever frozen
  }
}

// Activate automatically once halcyonToast is loaded
installSonnerBridge();

function mapSonnerTypeToKind(type: ToastT["type"]): HalcyonToastKind | null {
  switch (type) {
    case "success":
      return "success";
    case "error":
      return "error";
    case "warning":
      return "warning";
    case "info":
    case "normal":
    case "action":
    case "default":
    case undefined:
      return "info";
    case "loading":
      return null;
  }
}

function captureUnbridgedSonnerToasts(list: readonly (ToastT | { id: string | number; dismiss?: boolean })[]) {
  for (const item of list) {
    if (!item || ("dismiss" in item && item.dismiss)) continue;
    const t = item as ToastT;
    if (bridgedSonnerIds.has(t.id) || syncedSonnerIds.has(t.id)) continue;
    // Skip progress cards and custom JSX toasts that aren't standard text toasts
    if (t.jsx || t.className?.includes("halcyon-progress-toast") || t.className?.includes("halcyon-toast-shell")) {
      syncedSonnerIds.add(t.id);
      continue;
    }
    const kind = mapSonnerTypeToKind(t.type);
    if (!kind) continue;

    const rawTitle = resolveLazyNode(t.title);
    const rawDesc = resolveLazyNode(t.description);
    const titleText = extractPlainText(rawTitle).trim();
    const descText = extractPlainText(rawDesc).trim() || undefined;
    if (!titleText) continue;

    syncedSonnerIds.add(t.id);
    const enriched = enrichLegacyToast(kind, titleText, descText);
    recordActivityLog({
      kind,
      title: extractPlainText(enriched.title).trim() || titleText,
      description: extractPlainText(enriched.description).trim() || descText,
      category: enriched.category,
    });
  }
}

/**
 * Passive listener mounted in NotificationTray so even direct `toast("...")` or
 * `toast.promise(...)` calls that bypass `toast.success/error` are captured in the Activity Log.
 */
export function useSonnerHistorySync(): void {
  const { toasts } = useSonner();

  useEffect(() => {
    try {
      const history = toast.getHistory?.();
      if (Array.isArray(history) && history.length > 0) {
        captureUnbridgedSonnerToasts(history);
      }
    } catch {
      // Ignore if getHistory is unavailable
    }
  }, []);

  useEffect(() => {
    if (toasts.length > 0) {
      captureUnbridgedSonnerToasts(toasts);
    }
  }, [toasts]);
}
