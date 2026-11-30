import { useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlink,
  X,
} from "./icons";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "sonner";
import {
  isTauriEnv,
  type MorimensAwakener,
  type MorimensCardSlot,
  type MorimensChallengeCycle,
  type MorimensNotesResponse,
  type MorimensProfile,
  type MorimensStatus,
} from "../lib/tauri";
import { cn } from "../lib/utils";
import {
  EndgameResetPill,
  EndgameSquadStrip,
  PortraitFrame,
  ProfileSkeleton,
  formatEndgameCountdown,
  getDistinctSubtitle,
  getInteractiveCardStyle,
  getSelectedCardStyle,
  type EndgameSquadMember,
} from "./profiles/ProfilePrimitives";

const MORIMENS_ACCENT = "var(--tone-morimens)";

function openExternal(url: string) {
  if (isTauriEnv()) {
    openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

interface RealmPalette {
  /** Adaptive CSS variable for light & dark surfaces */
  cssVar: string;
  /** Bright hex explicitly for dark `#131215` photo scrim overlays */
  bright: string;
}

function getRealmPalette(realm: string): RealmPalette {
  switch (realm.toLowerCase()) {
    case "chaos":
      return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
    case "aequor":
      return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
    case "caro":
      return { cssVar: "var(--realm-caro)", bright: "#cf7d84" };
    case "ultra":
      return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
    default:
      return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
  }
}

function getChallengeAccent(id: string): RealmPalette {
  const low = id.toLowerCase();
  if (low.includes("dzone") || low.includes("tide")) {
    return { cssVar: "var(--realm-chaos)", bright: "#d6b46a" };
  }
  if (low.includes("dive") || low.includes("pdive")) {
    return { cssVar: "var(--realm-aequor)", bright: "#75a3cf" };
  }
  if (low.includes("rail")) {
    return { cssVar: "var(--realm-ultra)", bright: "#a696d6" };
  }
  return { cssVar: "var(--tone-morimens)", bright: MORIMENS_ACCENT };
}

function formatRarityTone(rarity: string): {
  text: string;
  bg: string;
  adaptiveColor: string;
} {
  switch (rarity.toLowerCase()) {
    case "genesis":
      return {
        text: "#e6c77e",
        bg: "rgba(214, 180, 106, 0.2)",
        adaptiveColor: "var(--realm-chaos)",
      };
    case "ssr":
      return {
        text: "#c7b6ec",
        bg: "rgba(166, 150, 214, 0.2)",
        adaptiveColor: "var(--realm-ultra)",
      };
    default:
      return {
        text: "#c5beb4",
        bg: "rgba(158, 152, 144, 0.16)",
        adaptiveColor: "var(--text-secondary)",
      };
  }
}

function formatEnlightenmentBadge(potency: number): string {
  if (potency <= 0) return "E0";
  if (potency <= 3) return `E${potency}`;
  return `+${potency}`;
}

function formatTalentKind(kind: string): string {
  switch (kind.toLowerCase()) {
    case "unique":
      return "Unique";
    case "madness":
      return "Madness";
    case "soulforge":
      return "Soulforge";
    case "gnostic":
      return "Gnostic";
    default:
      return kind;
  }
}

function formatLastOnline(unixSec: number): string | null {
  if (!unixSec || unixSec <= 0) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff = nowSec - unixSec;
  if (diff < 0) return "Recently active";
  if (diff < 3600) {
    const mins = Math.max(1, Math.floor(diff / 60));
    return `Active ${mins}m ago`;
  }
  if (diff < 86400) {
    const hrs = Math.floor(diff / 3600);
    return `Active ${hrs}h ago`;
  }
  const days = Math.floor(diff / 86400);
  return days === 1 ? "Active yesterday" : `Active ${days}d ago`;
}

function classifyCard(card: MorimensCardSlot): "exalt" | "basic" | "command" {
  if (card.cost !== null && card.cost >= 50) return "exalt";
  if (card.cost === 1 && /strike|defen[cs]e/i.test(card.name)) return "basic";
  return "command";
}

/* ===========================
   EMPIRICAL PORTRAIT FRAMING (ALL 63 AWAKENERS)
   Tuple: [faceCenterX, faceCenterY, headHeightRatio, imageAspectRatio]
   Measured via template-matching each Awakener's Portrait_Minihead inside
   Portrait_Middle (0.87–1.00 NCC across all 63 Eremora Awakeners) and visually
   verified on Roster (3/3.5), Inspector (3/4), and Showcase banner contact sheets.
=========================== */

type PortraitAnchor = readonly [fx: number, fy: number, headH: number, imgAr: number];

const DEFAULT_PORTRAIT_ANCHOR: PortraitAnchor = [0.5, 0.24, 0.16, 1.333];

const MORIMENS_PORTRAIT_ANCHORS: Record<string, PortraitAnchor> = {
  C06_AF: [0.504, 0.297, 0.178, 1.333], // "24" (1024x768)
  B06_AF: [0.379, 0.158, 0.159, 0.934], // Agrippa (956x1024)
  B03_AF: [0.387, 0.229, 0.178, 1.333], // Aigis (1024x768)
  C11_AF: [0.52, 0.12, 0.178, 1.333], // Alva (1024x768)
  D10_AF: [0.533, 0.405, 0.137, 1.275], // Arachne (1024x803)
  O05_AF: [0.387, 0.188, 0.178, 1.333], // Aurita (1024x768)
  O04_AF: [0.492, 0.104, 0.178, 1.333], // Caecus (1024x768)
  B11_AF: [0.465, 0.271, 0.149, 1.117], // Caraboo (1024x917)
  D09_AF: [0.555, 0.292, 0.178, 1.333], // Casiah (1024x768)
  D11_AF: [0.424, 0.277, 0.143, 1.328], // Castor (1024x771)
  O09_AF: [0.654, 0.232, 0.144, 1.333], // Celeste (1024x768)
  D13_AF: [0.691, 0.108, 0.186, 1.067], // Clementine (1024x960)
  O10_AF: [0.482, 0.326, 0.144, 1.333], // Corposant (1024x768)
  D02_AF: [0.516, 0.198, 0.164, 1.333], // Daffodil (1024x768)
  C02_AF: [0.518, 0.261, 0.17, 1.143], // Doll (1024x896)
  C02EX_AF: [0.606, 0.311, 0.159, 0.917], // Doll: Inferno (939x1024)
  B10_AF: [0.506, 0.309, 0.123, 0.934], // Doresain (956x1024)
  D08_AF: [0.656, 0.188, 0.178, 1.333], // Erica (1024x768)
  B09_AF: [0.52, 0.317, 0.159, 1.288], // Faint (1024x795)
  O03_AF: [0.473, 0.234, 0.164, 1.333], // Faros (1024x768)
  O06_AF: [0.551, 0.267, 0.179, 1.339], // Goliath (1024x765)
  D12_AF: [0.508, 0.177, 0.164, 1.333], // Hameln (1024x768)
  B05_AF: [0.393, 0.185, 0.199, 1.333], // Helot (1024x768)
  B05EX_AF: [0.674, 0.404, 0.13, 1.333], // Helot: Catena (1024x768)
  D06_AF: [0.527, 0.203, 0.178, 1.333], // Horla (1024x768)
  D07_AF: [0.467, 0.31, 0.144, 1.333], // Jenkin (1024x768)
  C12_AF: [0.592, 0.19, 0.17, 1.067], // Karen (1024x960)
  C16_AF: [0.432, 0.201, 0.199, 1.333], // Kathigu-Ra (1024x768)
  B08_AF: [0.463, 0.142, 0.204, 1.283], // Leigh (1024x798)
  C10_AF: [0.518, 0.258, 0.199, 1.333], // Lily (1024x768)
  D01_AF: [0.496, 0.104, 0.164, 1.333], // Liz (1024x768)
  C04_AF: [0.461, 0.24, 0.178, 1.333], // Lotan (1024x768)
  C04EX_AF: [0.471, 0.326, 0.13, 1.333], // Lotan: Cetarchon (1024x768)
  O07_AF: [0.533, 0.258, 0.144, 1.333], // Miryam (1024x768)
  C17_AF: [0.607, 0.236, 0.143, 1.326], // Mouchette (1024x772)
  O02_AF: [0.518, 0.31, 0.144, 1.333], // Murphy (1024x768)
  O02EX_AF: [0.396, 0.352, 0.144, 1.333], // Murphy: Fauxborn (1024x768)
  C07_AF: [0.262, 0.246, 0.185, 0.91], // Nautila (932x1024)
  C08_AF: [0.35, 0.211, 0.181, 1.139], // Nymphaea (1024x899)
  C03_AF: [0.426, 0.276, 0.178, 1.333], // Ogier (1024x768)
  C03EX_AF: [0.484, 0.401, 0.11, 1.333], // Ogier: Oathbound (1024x768)
  C09_AF: [0.732, 0.258, 0.185, 0.934], // Pandia (956x1024)
  B12_AF: [0.439, 0.201, 0.144, 1.333], // Pickman (1024x768)
  D14_AF: [0.41, 0.238, 0.146, 1.088], // Pollux (1024x941)
  O13_AF: [0.486, 0.315, 0.13, 1.333], // Pontos (1024x768)
  C01_AF: [0.59, 0.117, 0.185, 0.866], // Ramona (887x1024)
  C01EX_AF: [0.525, 0.367, 0.121, 1.243], // Ramona: Timeworn (1024x824)
  C05_AF: [0.469, 0.266, 0.178, 1.333], // Ryker (1024x768)
  B02_AF: [0.492, 0.177, 0.164, 1.333], // Salvador (1024x768)
  O08_AF: [0.281, 0.245, 0.178, 1.333], // Sanga (1024x768)
  B15_AF: [0.557, 0.466, 0.13, 1.333], // Saya (1024x768)
  B04_AF: [0.488, 0.25, 0.164, 1.333], // Sorel (1024x768)
  C15_AF: [0.482, 0.202, 0.135, 1.247], // Tawil (1024x821)
  B01_AF: [0.551, 0.164, 0.175, 1.315], // Thais (1024x779)
  D03_AF: [0.445, 0.312, 0.164, 1.333], // Tinct (1024x768)
  O01_AF: [0.506, 0.221, 0.13, 1.333], // Tulu (1024x768)
  O01EX01_AF: [0.455, 0.229, 0.142, 1.32], // Tulu: Godking (1024x776)
  B07_AF: [0.523, 0.234, 0.164, 1.333], // Uvhash (1024x768)
  C20_AF: [0.722, 0.264, 0.098, 0.934], // Vivian (956x1024)
  O11_AF: [0.545, 0.367, 0.144, 1.333], // Vortice (1024x768)
  D04_AF: [0.484, 0.276, 0.164, 1.333], // Wanda (1024x768)
  D05_AF: [0.339, 0.213, 0.159, 0.996], // Winkle (1020x1024)
  B14_AF: [0.564, 0.242, 0.144, 1.333], // Xu (1024x768)
};

type MorimensPortraitSlot = "roster" | "inspector" | "showcase";

interface MorimensPortraitFraming {
  focalPosition: string;
  scale: number;
  transformOrigin: string;
}

const PORTRAIT_SLOT_CONFIG: Record<
  MorimensPortraitSlot,
  { boxAr: number; tx: number; ty: number; targetHeadH: number; maxZ: number }
> = {
  roster: { boxAr: 3 / 3.5, tx: 0.5, ty: 0.33, targetHeadH: 0.25, maxZ: 2.35 },
  inspector: { boxAr: 3 / 4, tx: 0.5, ty: 0.3, targetHeadH: 0.23, maxZ: 2.35 },
  showcase: { boxAr: 2.0, tx: 0.58, ty: 0.38, targetHeadH: 0.34, maxZ: 1.85 },
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function getMorimensPortraitFraming(
  unit: MorimensAwakener,
  slot: MorimensPortraitSlot
): MorimensPortraitFraming {
  if (!unit.image_url) {
    return { focalPosition: "50% 50%", scale: 1, transformOrigin: "50% 50%" };
  }

  const resMatch = unit.image_url.match(/Portrait_Middle_Awaker_([A-Za-z0-9_]+)\./i);
  const anchor =
    (resMatch && MORIMENS_PORTRAIT_ANCHORS[resMatch[1].toUpperCase()]) ||
    DEFAULT_PORTRAIT_ANCHOR;
  const [fx, fy, headH, imgAr] = anchor;
  const { boxAr, tx, ty, targetHeadH, maxZ } = PORTRAIT_SLOT_CONFIG[slot];

  const rw = imgAr >= boxAr ? imgAr / boxAr : 1;
  const rh = imgAr >= boxAr ? 1 : boxAr / imgAr;

  const px = rw > 1.001 ? clamp01((fx * rw - tx) / (rw - 1)) : fx;
  const py = rh > 1.001 ? clamp01((fy * rh - ty) / (rh - 1)) : fy;

  const sx = fx * rw - px * (rw - 1);
  const sy = fy * rh - py * (rh - 1);

  const zHead = targetHeadH / Math.max(headH * rh, 0.05);
  let zPan = 1;
  if (sx > tx + 0.025 && sx < 0.99) {
    zPan = Math.max(zPan, (1 - tx) / (1 - sx));
  } else if (sx < tx - 0.025 && sx > 0.01) {
    zPan = Math.max(zPan, tx / sx);
  }
  if (sy > ty + 0.04 && sy < 0.99) {
    zPan = Math.max(zPan, (1 - ty) / (1 - sy));
  }

  const z = Math.max(1, Math.min(maxZ, Math.max(zHead, Math.min(zPan, maxZ))));
  const ox = z > 1.005 ? clamp01((z * sx - tx) / (z - 1)) : 0.5;
  const oy = z > 1.005 ? clamp01((z * sy - ty) / (z - 1)) : 0.5;

  return {
    focalPosition: `${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%`,
    scale: Number(z.toFixed(3)),
    transformOrigin: `${(ox * 100).toFixed(1)}% ${(oy * 100).toFixed(1)}%`,
  };
}

function getDitherOffset(id: number, name: string): string {
  let seed = id > 0 ? id : 0;
  if (seed === 0) {
    for (let i = 0; i < name.length; i++) {
      seed = (seed * 31 + name.charCodeAt(i)) | 0;
    }
  }
  const x = Math.abs(seed * 73) % 240;
  const y = Math.abs(seed * 131) % 240;
  return `${x}px ${y}px`;
}

const MORIMENS_REALMS = ["All", "Chaos", "Aequor", "Caro", "Ultra"] as const;

/* ===========================
   SETTINGS CONNECT CARD
=========================== */

export function MorimensConnectCard({
  status,
  syncing,
  onConnect,
  onDisconnect,
  onRefresh,
}: {
  status: MorimensStatus | null;
  syncing: boolean;
  onConnect: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [uidInput, setUidInput] = useState("");
  const [saving, setSaving] = useState(false);
  const connected = Boolean(status?.connected);

  const handleSave = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onConnect(trimmed);
      setUidInput("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="surface-card rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: MORIMENS_ACCENT }}
            />
            <span>Morimens (Eremora)</span>
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            Public profile lookup by UID via eremora.com — no login, token, or cookies required.
          </p>
        </div>

        {connected && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefresh}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
              />
              <span>{syncing ? "Syncing…" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => onDisconnect()}
              className="btn-press inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 text-[11.5px] text-[var(--danger-text)] hover:bg-[var(--danger-hover)]"
            >
              <Unlink aria-hidden="true" className="h-3 w-3" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {connected && status?.account ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <PortraitFrame
              src={status.account.avatar_url}
              alt={status.account.name}
              fallbackText="MR"
              variant="avatar"
              isCroppedFace
              accentColor="var(--tone-morimens)"
              className="h-9 w-9 shrink-0 rounded-lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                  {status.account.name}
                </span>
                <span className="tabular-nums-ui rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-secondary)]">
                  Lv. {status.account.level}
                </span>
              </div>
              <div className="font-mono-tech text-[11px] text-[var(--text-muted)]">
                UID {status.account.uid}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openExternal(`https://eremora.com/u/${status.account!.uid}`)}
            className="btn-press inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Open on Eremora</span>
            <ExternalLink aria-hidden="true" className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="p-5 space-y-2.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="Morimens UID (e.g. 101498467) or eremora.com/u/…"
              className="font-mono-tech h-9 flex-1 min-w-[200px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] outline-none focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const text = await navigator.clipboard.readText();
                  if (!text.trim()) {
                    toast.info("Your clipboard is empty");
                    return;
                  }
                  setUidInput(text.trim());
                } catch {
                  toast.error("Couldn't read clipboard — press Ctrl+V instead");
                }
              }}
              title="Paste from clipboard"
              className="btn-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              disabled={saving || !uidInput.trim()}
              onClick={handleSave}
              className="btn-press btn-tactile inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-3.5 text-[12px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{saving ? "Linking…" : "Link UID"}</span>
            </button>
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            <span>Find your numeric UID on your in-game profile card.</span>
            <button
              type="button"
              onClick={() => openExternal("https://eremora.com")}
              className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <span>Browse eremora.com</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
          </p>
        </div>
      )}
    </section>
  );
}

/* ===========================
   SHARED ENLIGHTENMENT PIPS
=========================== */

function EnlightenmentPips({
  unlocked,
  total,
  potency,
  color,
  onPhoto = false,
  compact = false,
}: {
  unlocked: number;
  total: number;
  potency: number;
  color: string;
  onPhoto?: boolean;
  compact?: boolean;
}) {
  const pipCount = Math.min(4, Math.max(3, total || 3));
  const lit = Math.min(pipCount, Math.max(unlocked, Math.min(3, potency)));
  return (
    <span
      className={cn(
        "inline-flex items-center",
        compact ? "gap-1" : "gap-1.5"
      )}
      title={`Enlightenment ${formatEnlightenmentBadge(potency)}`}
    >
      <span className={cn("inline-flex items-center", compact ? "gap-1" : "gap-1.5")}>
        {Array.from({ length: pipCount }).map((_, idx) => {
          const isLit = idx < lit;
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                "inline-block rotate-45 rounded-[1px] transition-colors",
                compact ? "h-[5px] w-[5px]" : "h-[6px] w-[6px]"
              )}
              style={
                isLit
                  ? {
                      backgroundColor: color,
                      boxShadow: onPhoto ? `0 0 6px ${color}88` : undefined,
                    }
                  : {
                      border: onPhoto
                        ? "1px solid rgba(236, 231, 223, 0.3)"
                        : "1px solid var(--border-strong)",
                    }
              }
            />
          );
        })}
      </span>
      <span
        className={cn(
          "tabular-nums-ui font-semibold leading-none",
          compact ? "text-[10px]" : "text-[11px]"
        )}
        style={{ color }}
      >
        {formatEnlightenmentBadge(potency)}
      </span>
    </span>
  );
}

/* ===========================
   1. KEEPER DOSSIER HEADER
=========================== */

function KeeperHeaderCard({
  profile,
  copiedUid,
  onCopyUid,
  onToggleSwitchUid,
  onDisconnect,
}: {
  profile: MorimensProfile;
  copiedUid: boolean;
  onCopyUid: (uid: string) => void;
  onToggleSwitchUid: () => void;
  onDisconnect: () => void;
}) {
  const [failedFrameUrl, setFailedFrameUrl] = useState<string | null>(null);

  const frameBroken = Boolean(
    profile.frame_url && failedFrameUrl === profile.frame_url
  );
  const dossierPalette = getRealmPalette(profile.showcase?.realm ?? "");

  const safeNameColor = profile.name_color || undefined;

  const stats = [
    { label: "Collection", value: profile.collection_count },
    { label: "Likes", value: profile.likes },
    { label: "Followers", value: profile.followers },
    { label: "Assists", value: profile.assists },
    { label: "Visitors", value: profile.visitors },
  ];

  return (
    <section className="surface-card-lifted relative overflow-hidden rounded-xl">
      {/* Subtle realm atmospheric wash + corner dither */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(460px 190px at 94% 0%, color-mix(in srgb, ${dossierPalette.cssVar} 14%, transparent), transparent 72%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute right-0 top-0 h-28 w-56 opacity-40"
        style={{
          maskImage:
            "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 78%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 90% 90% at 100% 0%, black 0%, transparent 78%)",
        }}
      />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-5 py-4.5">
        <div className="flex items-center gap-4 min-w-0">
          {/* 64px Keeper Avatar with optional Eremora frame overlay */}
          <div className="relative h-16 w-16 shrink-0">
            <PortraitFrame
              src={profile.avatar_url}
              alt={profile.name}
              fallbackText={profile.name}
              variant="avatar"
              isCroppedFace
              accentColor={dossierPalette.cssVar}
              className={cn(
                "h-full w-full",
                profile.frame_url && !frameBroken ? "border-transparent" : ""
              )}
            />
            {profile.frame_url && !frameBroken && (
              <img
                src={profile.frame_url}
                alt=""
                aria-hidden="true"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedFrameUrl(profile.frame_url ?? null)}
                className="pointer-events-none absolute -inset-[5px] h-[calc(100%+10px)] w-[calc(100%+10px)] object-contain"
              />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className="font-display text-[23px] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--text-primary)] truncate"
                style={safeNameColor ? { color: safeNameColor } : undefined}
              >
                {profile.name}
              </h2>
              <span className="tabular-nums-ui rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                Lv. {profile.level}
              </span>
              <button
                type="button"
                onClick={() => onCopyUid(profile.uid)}
                title="Copy UID"
                className="btn-press font-mono-tech inline-flex items-center gap-1 rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <span>UID {profile.uid}</span>
                {copiedUid ? (
                  <Check className="h-2.5 w-2.5 text-[var(--tone-success)]" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
              </button>
            </div>

            {profile.note && (
              <p className="mt-1.5 max-w-[60ch] text-[12.5px] leading-snug text-[var(--text-secondary)] truncate">
                “{profile.note}”
              </p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-[11px] text-[var(--text-subtle)]">
              {profile.frame_name && <span>{profile.frame_name}</span>}
              {profile.birthday && <span>Birthday {profile.birthday}</span>}
              {formatLastOnline(profile.last_online) && (
                <span>{formatLastOnline(profile.last_online)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Right actions */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openExternal(profile.eremora_url)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <span>Eremora</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onToggleSwitchUid}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>Switch UID</span>
            </button>
            <button
              type="button"
              onClick={onDisconnect}
              aria-label="Disconnect Morimens UID"
              title="Disconnect Morimens UID"
              className="btn-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
            >
              <Unlink aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Unboxed inline stat strip (no spreadsheet grid walls) */}
      <div className="relative z-10 flex flex-wrap items-center gap-x-6 gap-y-1.5 border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-5 py-2.5">
        {stats.map((item) => (
          <div key={item.label} className="inline-flex items-baseline gap-1.5">
            <span className="text-[11.5px] text-[var(--text-muted)]">
              {item.label}
            </span>
            <span className="tabular-nums-ui text-[13px] font-medium text-[var(--text-primary)]">
              {item.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ===========================
   2. SHOWCASE SPOTLIGHT & TEAM QUARTET
=========================== */

function SpotlightAwakenerCard({
  unit,
  isSelected,
  onSelect,
}: {
  unit: MorimensAwakener;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const splash = unit.image_url || unit.mini_url;
  const framing = getMorimensPortraitFraming(unit, "showcase");
  const ditherPos = getDitherOffset(unit.id, unit.name);
  const madness = unit.talents.find((t) => t.kind === "madness")?.level;
  const soulforge = unit.talents.find((t) => t.kind === "soulforge")?.level;
  const gnostic = unit.talents.find((t) => t.kind === "gnostic")?.level;

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      style={getInteractiveCardStyle(realm.bright, isSelected, {
        elevateBackground: false,
      })}
      className="surface-card surface-card-interactive group relative flex min-h-[228px] w-full flex-col justify-between overflow-hidden rounded-xl bg-[#131215] text-left"
    >
      {/* Subtle realm radial aura + organic Bayer dither behind the headshot splash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(480px 260px at 72% 48%, ${realm.bright}2b, transparent 72%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
        style={{ backgroundPosition: ditherPos }}
      />

      {/* Empirically framed upper-body / headshot splash art spanning the right ~65% of the Showcase banner */}
      {splash && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-[68%] sm:w-[64%] overflow-hidden"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 20%, black 46%)",
          }}
        >
          <div
            className="h-full w-full"
            style={
              framing.scale > 1.005
                ? {
                    transform: `scale(${framing.scale})`,
                    transformOrigin: framing.transformOrigin,
                  }
                : undefined
            }
          >
            <PortraitFrame
              src={unit.image_url || unit.mini_url}
              fallbackSrc={unit.mini_url}
              alt={unit.name}
              variant="bust"
              scrim={false}
              focalPosition={framing.focalPosition}
              accentColor={realm.bright}
              hoverScale
              className="h-full w-full !bg-transparent"
            />
          </div>
        </div>
      )}

      {/* Left readability scrim for narrow viewports */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[56%] bg-gradient-to-r from-[#131215] via-[#131215]/85 to-transparent"
      />

      {/* Left-aligned editorial dossier content */}
      <div className="relative z-10 flex flex-1 flex-col justify-between p-4 sm:p-5 max-w-[66%] sm:max-w-[54%]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="rounded-md px-2 py-0.5 text-[10.5px] font-medium"
            style={{
              color: rarity.text,
              backgroundColor: rarity.bg,
            }}
          >
            {unit.rarity || "SSR"}
          </span>
          <span className="tabular-nums-ui text-[11px] font-medium text-[#c5beb4]">
            Showcase · Lv. {unit.level}
          </span>
        </div>

        <div className="mt-4">
          <div className="flex items-center gap-2 text-[11.5px] text-[#c5beb4]">
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: realm.bright }}
            />
            <span>{unit.realm}</span>
            {unit.role && <span className="text-[#9e9890]">{unit.role}</span>}
          </div>

          <div className="font-display mt-1 text-[26px] font-semibold leading-[1.08] tracking-[-0.028em] text-[#ece7df]">
            {unit.name}
          </div>

          <div className="mt-2.5">
            <EnlightenmentPips
              unlocked={unit.enlight_unlocked}
              total={unit.enlight_total}
              potency={unit.potency_level}
              color={realm.bright}
              onPhoto
            />
          </div>
        </div>
      </div>

      {/* Integrated matte talent & inspect footer */}
      <div className="tabular-nums-ui relative z-10 flex items-center justify-between gap-2 border-t border-white/10 bg-[#131215]/88 px-4 sm:px-5 py-2 text-[11px]">
        <div className="flex items-center gap-3 text-[#9e9890] min-w-0 truncate">
          {madness !== undefined && <span>Mad {madness}</span>}
          {soulforge !== undefined && <span>SF {soulforge}</span>}
          {gnostic !== undefined && <span>Gno {gnostic}</span>}
        </div>
        <span
          className="inline-flex shrink-0 items-center gap-0.5 font-medium"
          style={{ color: isSelected ? realm.bright : "#c5beb4" }}
        >
          <span>{isSelected ? "Inspecting" : "Inspect deck"}</span>
          <ChevronRight className="h-3 w-3" />
        </span>
      </div>
    </button>
  );
}

function TeamAwakenerCard({
  unit,
  slotLabel,
  isSelected,
  onSelect,
}: {
  unit: MorimensAwakener;
  slotLabel: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const portraitSrc = unit.image_url || unit.mini_url;
  const framing = getMorimensPortraitFraming(unit, "roster");
  const ditherPos = getDitherOffset(unit.id, unit.name);
  const enlightBadge = formatEnlightenmentBadge(unit.potency_level);

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      title={`${unit.name} · ${unit.realm}${unit.role ? ` · ${unit.role}` : ""} · Lv. ${unit.level} · ${enlightBadge}`}
      onClick={onSelect}
      style={getInteractiveCardStyle(realm.cssVar, isSelected)}
      className="surface-card btn-press group relative flex flex-col overflow-hidden rounded-xl text-left"
    >
      {/* Tall HSR/ZZZ-style Portrait Bay */}
      <div
        className="relative aspect-[3/3.5] w-full overflow-hidden bg-[#131215]"
        style={{
          background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${realm.bright} 20%, transparent), #131215 76%)`,
        }}
      >
        <div
          aria-hidden="true"
          className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
          style={{ backgroundPosition: ditherPos }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
          style={{ backgroundColor: realm.bright }}
        />
        <div
          className="relative z-10 h-full w-full"
          style={
            framing.scale > 1.005
              ? {
                  transform: `scale(${framing.scale})`,
                  transformOrigin: framing.transformOrigin,
                }
              : undefined
          }
        >
          <PortraitFrame
            src={portraitSrc}
            fallbackSrc={unit.mini_url}
            alt={unit.name}
            variant="bust"
            focalPosition={framing.focalPosition}
            scrim={false}
            accentColor={realm.bright}
            hoverScale
            className="h-full w-full !bg-transparent"
          />
        </div>

        {/* Top-left Rarity & Top-right Enlightenment Corner Badges */}
        <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-center justify-between gap-1">
          <span
            className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold leading-none backdrop-blur-sm ring-1 ring-white/10"
            style={{
              color: rarity.text,
              backgroundColor: `color-mix(in srgb, ${rarity.bg} 78%, rgba(19, 18, 21, 0.84))`,
            }}
          >
            {unit.rarity || "SSR"}
          </span>
          <span
            className="font-mono-tech tabular-nums-ui rounded-[5px] bg-[#131215]/88 px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-white/10"
            style={{ color: realm.bright }}
          >
            {enlightBadge}
          </span>
        </div>
      </div>

      {/* Clean 2-Line Gallery Footer */}
      <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-recessed)] px-2.5 py-2 space-y-1">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span
            title={unit.name}
            className="text-[12px] font-semibold leading-[1.2] text-[var(--text-primary)] truncate"
          >
            {unit.name}
          </span>
          <span className="tabular-nums-ui shrink-0 text-[10.5px] font-medium text-[var(--text-secondary)]">
            Lv. {unit.level}
          </span>
        </div>
        <div className="flex items-center justify-between gap-1.5 min-w-0 text-[10.5px]">
          <span className="inline-flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: realm.cssVar }}
            />
            <span className="truncate">{unit.realm}</span>
          </span>
          <span className="truncate text-[var(--text-subtle)]">
            {unit.role || slotLabel}
          </span>
        </div>
      </div>
    </button>
  );
}

/* ===========================
   3. TACTILE DECK & ENLIGHTENMENT INSPECTOR
=========================== */

const TALENT_ORDER = ["unique", "madness", "soulforge", "gnostic"] as const;

function ArithmeticaCostBadge({
  cost,
  accent,
  isBasic,
}: {
  cost: number | null;
  accent: string;
  isBasic: boolean;
}) {
  const hasCost = cost !== null;
  const isTinted = hasCost && !isBasic && cost > 0;

  return (
    <span
      className="relative inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center"
      title={hasCost ? `${cost} Arithmetica` : "Passive / 0 cost"}
    >
      <span
        aria-hidden="true"
        className="absolute h-[17px] w-[17px] rotate-45 rounded-[2.5px] border transition-colors"
        style={
          isTinted
            ? {
                borderColor: `color-mix(in srgb, ${accent} 58%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${accent} 14%, var(--bg-elevated))`,
              }
            : hasCost
            ? {
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-elevated)",
              }
            : {
                borderColor: "var(--border-hairline)",
                backgroundColor: "var(--bg-sidebar)",
              }
        }
      />
      <span
        className={cn(
          "tabular-nums-ui relative z-10 font-semibold leading-none",
          hasCost ? "text-[11px]" : "text-[10px] text-[var(--text-muted)]"
        )}
        style={isTinted ? { color: accent } : hasCost ? { color: "var(--text-primary)" } : undefined}
      >
        {hasCost ? cost : "—"}
      </span>
    </span>
  );
}

function AwakenerDetailPanel({
  unit,
  slotLabel,
  onClose,
}: {
  unit: MorimensAwakener;
  slotLabel: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const realm = getRealmPalette(unit.realm);
  const rarity = formatRarityTone(unit.rarity);
  const heroPortrait = unit.image_url || unit.mini_url;
  const inspectorFraming = getMorimensPortraitFraming(unit, "inspector");
  const ditherPos = getDitherOffset(unit.id, unit.name);
  const exaltCards = unit.cards.filter((c) => classifyCard(c) === "exalt");
  const deckCards = unit.cards.filter((c) => classifyCard(c) !== "exalt");
  const detailedDeckCards = deckCards.filter(
    (c) => Boolean(c.desc && c.desc.trim().length > 0)
  );
  const compactDeckCards = deckCards.filter(
    (c) => !c.desc || c.desc.trim().length === 0
  );
  const orderedTalents = [...unit.talents].sort((a, b) => {
    const ai = TALENT_ORDER.indexOf(
      a.kind.toLowerCase() as (typeof TALENT_ORDER)[number]
    );
    const bi = TALENT_ORDER.indexOf(
      b.kind.toLowerCase() as (typeof TALENT_ORDER)[number]
    );
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const enlPct =
    unit.enlight_total > 0
      ? Math.min(100, Math.round((unit.enlight_unlocked / unit.enlight_total) * 100))
      : 0;

  return (
    <div className="animate-panel-enter surface-card-lifted rounded-xl overflow-hidden">
      {/* Occult top realm hairline */}
      <div
        aria-hidden="true"
        className="h-[2px] w-full"
        style={{
          background: `linear-gradient(90deg, ${realm.cssVar} 0%, color-mix(in srgb, ${realm.cssVar} 55%, transparent) 68%, transparent 100%)`,
        }}
      />

      {/* Sleek Awakener Sheet Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rotate-45 rounded-[1.5px]"
            style={{
              backgroundColor: realm.cssVar,
              boxShadow: `0 0 0 3px color-mix(in srgb, ${realm.cssVar} 18%, transparent)`,
            }}
          />
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
            <span className="font-display text-[17px] font-semibold leading-none tracking-[-0.02em] text-[var(--text-primary)]">
              {unit.name}
            </span>
            <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
              {slotLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
              <span style={{ color: realm.cssVar }}>{unit.realm}</span>
              {unit.role && (
                <>
                  <span aria-hidden="true" className="text-[var(--text-subtle)]">
                    ·
                  </span>
                  <span>{unit.role}</span>
                </>
              )}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="btn-press inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3.5 w-3.5" />
          <span>Close</span>
        </button>
      </div>

      {/* 12-Col Occult Arcana Body: Hero Portrait & Talents (3) | Skill Deck (5) | Enlightenment Spine (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]">
        {/* Left: Atmospheric Vertical Portrait Bay & Talents */}
        <div className="lg:col-span-3 flex flex-col gap-3 bg-[var(--bg-recessed)]/55 p-4">
          <div
            className="relative overflow-hidden rounded-xl border bg-[#131215] aspect-[16/10] sm:aspect-[16/9] lg:aspect-[3/4] lg:min-h-[220px]"
            style={{
              borderColor: `color-mix(in srgb, ${realm.cssVar} 34%, var(--border-hairline))`,
            }}
          >
            {/* Subtle realm radial aura + organic Bayer dither */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(220px 180px at 50% 30%, ${realm.bright}38, transparent 74%)`,
              }}
            />
            <div
              aria-hidden="true"
              className="chrome-dither pointer-events-none absolute inset-0 opacity-35"
              style={{ backgroundPosition: ditherPos }}
            />

            {/* Occult corner hairline ornaments */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-2 top-2 z-20 h-2.5 w-2.5 border-l border-t"
              style={{ borderColor: `${realm.bright}66` }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 top-2 z-20 h-2.5 w-2.5 border-r border-t"
              style={{ borderColor: `${realm.bright}66` }}
            />

            {heroPortrait && (
              <div
                className="relative z-10 h-full w-full"
                style={
                  inspectorFraming.scale > 1.005
                    ? {
                        transform: `scale(${inspectorFraming.scale})`,
                        transformOrigin: inspectorFraming.transformOrigin,
                      }
                    : undefined
                }
              >
                <PortraitFrame
                  src={heroPortrait}
                  fallbackSrc={unit.mini_url}
                  alt={unit.name}
                  variant="bust"
                  scrim={false}
                  focalPosition={inspectorFraming.focalPosition}
                  accentColor={realm.bright}
                  className="h-full w-full !bg-transparent"
                />
              </div>
            )}

            {/* Deep bottom vignette for legible level & enlightenment overlay */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                background:
                  "linear-gradient(to top, rgba(19,18,21,0.95) 0%, rgba(19,18,21,0.52) 38%, rgba(19,18,21,0.08) 72%, transparent 100%)",
              }}
            />

            {/* Top-left rarity emblem */}
            <span
              className="absolute left-3 top-3 z-20 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide backdrop-blur-sm"
              style={{
                color: rarity.text,
                backgroundColor: `color-mix(in srgb, ${rarity.bg} 85%, rgba(19, 18, 21, 0.72))`,
              }}
            >
              {unit.rarity || "SSR"}
            </span>

            {/* Bottom level & Enlightenment badge */}
            <div className="absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-end justify-between gap-2 p-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.09em] text-[#9e9890]">
                  Awakener
                </div>
                <div className="font-display tabular-nums-ui text-[19px] font-semibold leading-tight text-[#ece7df] drop-shadow-sm">
                  Lv. {unit.level}
                </div>
              </div>
              <span
                className="tabular-nums-ui inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10.5px] font-semibold backdrop-blur-sm"
                style={{
                  color: realm.bright,
                  backgroundColor: "rgba(19, 18, 21, 0.8)",
                  border: `1px solid ${realm.bright}52`,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rotate-45 rounded-[0.5px]"
                  style={{ backgroundColor: realm.bright }}
                />
                <span>
                  Enlightenment {formatEnlightenmentBadge(unit.potency_level)}
                </span>
              </span>
            </div>
          </div>

          {/* 4 Crisp Talent Pills (Unique, Madness, Soulforge, Gnostic) */}
          {orderedTalents.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                <span>Talents</span>
                <span className="tabular-nums-ui">
                  {orderedTalents.length}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 xl:grid-cols-2 gap-1.5">
                {orderedTalents.map((t) => (
                  <div
                    key={t.kind}
                    className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 px-2.5 py-1.5"
                  >
                    <span className="truncate text-[11px] text-[var(--text-muted)]">
                      {formatTalentKind(t.kind)}
                    </span>
                    <span className="tabular-nums-ui shrink-0 text-[11.5px] font-semibold text-[var(--text-primary)]">
                      Lv. {t.level}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Center (Main Column): Priority Skill Deck */}
        <div className="lg:col-span-5 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Skill deck
            </span>
            <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
              {unit.cards.length} {unit.cards.length === 1 ? "card" : "cards"}
            </span>
          </div>

          {unit.cards.length === 0 ? (
            <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-3 text-[11.5px] text-[var(--text-muted)]">
              No skill deck cards returned for this Awakener.
            </div>
          ) : (
            <div className="space-y-3">
              {/* Elevated Exalt Card(s) */}
              {exaltCards.map((card, idx) => (
                <div
                  key={`exalt-${card.name}-${idx}`}
                  className="relative overflow-hidden rounded-xl border p-3.5"
                  style={{
                    borderColor: `color-mix(in srgb, ${realm.cssVar} 44%, var(--border-hairline))`,
                    background: `linear-gradient(128deg, color-mix(in srgb, ${realm.cssVar} 17%, var(--bg-recessed)) 0%, color-mix(in srgb, ${realm.cssVar} 5%, var(--bg-recessed)) 58%, var(--bg-recessed) 100%)`,
                    boxShadow: `inset 0 1px 0 color-mix(in srgb, ${realm.cssVar} 26%, transparent)`,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: realm.cssVar }}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `radial-gradient(200px 90px at 100% 0%, color-mix(in srgb, ${realm.cssVar} 14%, transparent), transparent 74%)`,
                    }}
                  />

                  <div className="relative z-10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="tabular-nums-ui inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide"
                          style={{
                            color: realm.cssVar,
                            borderColor: `color-mix(in srgb, ${realm.cssVar} 46%, transparent)`,
                            backgroundColor: `color-mix(in srgb, ${realm.cssVar} 16%, var(--bg-surface))`,
                          }}
                        >
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 rotate-45 rounded-[0.5px]"
                            style={{ backgroundColor: realm.cssVar }}
                          />
                          <span>{card.cost} Aliemus</span>
                        </span>
                        <span className="font-display truncate text-[14px] font-semibold text-[var(--text-primary)]">
                          {card.name}
                        </span>
                      </div>
                      <span className="tabular-nums-ui shrink-0 rounded-md bg-[var(--bg-elevated)]/85 px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        Lv. {card.level}
                      </span>
                    </div>

                    {card.desc && card.desc.trim().length > 0 && (
                      <p className="mt-2 text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                        {card.desc}
                      </p>
                    )}
                  </div>
                </div>
              ))}

              {/* Command & Basic Cards with Descriptions */}
              {detailedDeckCards.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {detailedDeckCards.map((card, idx) => {
                    const kind = classifyCard(card);
                    return (
                      <div
                        key={`card-${card.name}-${idx}`}
                        className={cn(
                          "flex flex-col rounded-xl border border-[var(--border-hairline)] p-3",
                          kind === "basic"
                            ? "bg-[var(--bg-recessed)]/70"
                            : "bg-[var(--bg-recessed)]"
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <ArithmeticaCostBadge
                              cost={card.cost}
                              accent={realm.cssVar}
                              isBasic={kind === "basic"}
                            />
                            <span className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                              {card.name}
                            </span>
                          </div>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {card.level}
                          </span>
                        </div>
                        <p className="mt-2 text-[11.5px] leading-[1.5] text-[var(--text-secondary)]">
                          {card.desc}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Compact Passive / Token Chips (cards with empty descriptions) */}
              {compactDeckCards.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                    Passives &amp; tokens
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {compactDeckCards.map((card, idx) => {
                      const kind = classifyCard(card);
                      return (
                        <div
                          key={`compact-${card.name}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-recessed)]/75 px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ArithmeticaCostBadge
                              cost={card.cost}
                              accent={realm.cssVar}
                              isBasic={kind === "basic"}
                            />
                            <span className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {card.name}
                            </span>
                          </div>
                          <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-muted)]">
                            Lv. {card.level}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Enlightenment Tarot Spine */}
        <div className="lg:col-span-4 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              Enlightenment
            </span>
            <div className="flex items-center gap-2">
              <div
                role="progressbar"
                aria-label="Enlightenment progress"
                aria-valuenow={unit.enlight_unlocked}
                aria-valuemin={0}
                aria-valuemax={unit.enlight_total}
                className="h-1 w-14 overflow-hidden rounded-full bg-[var(--bg-elevated)]"
              >
                <div
                  className="h-full rounded-full"
                  style={{ width: `${enlPct}%`, backgroundColor: realm.cssVar }}
                />
              </div>
              <span className="tabular-nums-ui text-[11px] text-[var(--text-muted)]">
                {unit.enlight_unlocked}/{unit.enlight_total}
              </span>
            </div>
          </div>

          {unit.enlightenment.length > 0 ? (
            <div className="relative pl-5">
              {/* Continuous vertical tarot rail */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-[4.5px] top-2 bottom-2 w-px bg-[var(--border-hairline)]"
              />
              <div className="divide-y divide-[var(--border-subtle)]">
                {unit.enlightenment.map((node, idx) => (
                  <div
                    key={`${node.name}-${idx}`}
                    className="relative py-2 first:pt-0.5 last:pb-0.5"
                  >
                    {/* Tarot diamond node marker */}
                    <span
                      aria-hidden="true"
                      className="absolute -left-[20px] top-[6px] h-[9px] w-[9px] rotate-45 rounded-[1.5px]"
                      style={
                        node.unlocked
                          ? {
                              backgroundColor: realm.cssVar,
                              boxShadow: `0 0 0 3px color-mix(in srgb, ${realm.cssVar} 20%, transparent)`,
                            }
                          : {
                              backgroundColor: "var(--bg-notes-card)",
                              border: "1.5px solid var(--border-strong)",
                            }
                      }
                    />
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className={cn(
                          "text-[12px] leading-snug",
                          node.unlocked
                            ? "font-semibold text-[var(--text-primary)]"
                            : "font-medium text-[var(--text-muted)]"
                        )}
                      >
                        {node.name}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui shrink-0 text-[10.5px] font-medium",
                          node.unlocked
                            ? "text-[var(--tone-success)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {node.unlocked ? "Unlocked" : "Dormant"}
                      </span>
                    </div>
                    {node.desc && (
                      <p
                        className={cn(
                          "mt-1 text-[11.5px] leading-[1.5]",
                          node.unlocked
                            ? "text-[var(--text-secondary)]"
                            : "text-[var(--text-subtle)]"
                        )}
                      >
                        {node.desc}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg bg-[var(--bg-recessed)] px-3 py-3 text-[11.5px] text-[var(--text-muted)]">
              No Enlightenment nodes returned for this Awakener.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ===========================
   4. ATMOSPHERIC CHALLENGE CYCLE CARD
=========================== */

function ChallengeCard({
  challenge,
  expanded,
  onToggle,
}: {
  challenge: MorimensChallengeCycle;
  expanded: boolean;
  onToggle: () => void;
}) {
  const endUnix =
    challenge.end_time > 0
      ? challenge.end_time
      : challenge.ends_in > 0
      ? Math.floor(Date.now() / 1000) + challenge.ends_in
      : 0;
  const timer = formatEndgameCountdown(endUnix);
  const cleared = Boolean(challenge.latest_score && challenge.latest_score > 0);
  const modeAccent = getChallengeAccent(challenge.id);
  const hasDetails =
    challenge.stages.length > 0 || challenge.latest_team.length > 0;
  const scoreRatio =
    challenge.career_best &&
    challenge.career_best > 0 &&
    challenge.latest_score !== null &&
    challenge.latest_score > 0
      ? Math.min(100, Math.round((challenge.latest_score / challenge.career_best) * 100))
      : null;

  const challengeSubtitle = getDistinctSubtitle(challenge.name, challenge.subtitle);

  return (
    <div
      style={
        expanded
          ? getSelectedCardStyle(modeAccent.cssVar, { topTint: true })
          : undefined
      }
      className="surface-card rounded-xl overflow-hidden flex flex-col transition-[border-color,background-color,box-shadow] duration-150"
    >
      {/* Mode-tinted top hairline */}
      <span
        aria-hidden="true"
        className="h-[2px] w-full shrink-0 transition-opacity duration-150"
        style={{ backgroundColor: modeAccent.cssVar, opacity: expanded ? 0.95 : 0.7 }}
      />

      <div className="p-4 flex flex-col gap-3">
        {/* Title + reset pill */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
              {challenge.name}
            </div>
            {challengeSubtitle && (
              <div className="mt-0.5 text-[11px] text-[var(--text-subtle)] truncate">
                {challengeSubtitle}
              </div>
            )}
          </div>
          <EndgameResetPill
            label={timer.label}
            tier={timer.tier}
            cleared={cleared}
            expanded={expanded}
          />
        </div>

        {/* Hero Best Score + Latest vs Best gauge */}
        <div className="space-y-2">
          {challenge.career_best !== null || challenge.latest_score !== null ? (
            <div className="flex items-baseline justify-between gap-2">
              {challenge.career_best !== null ? (
                <div>
                  <div className="text-[10.5px] text-[var(--text-muted)]">
                    Career best
                  </div>
                  <div
                    className="font-display tabular-nums-ui mt-0.5 text-[25px] font-semibold leading-none tracking-[-0.03em]"
                    style={{ color: modeAccent.cssVar }}
                  >
                    {challenge.id === "railway"
                      ? `Lv. ${challenge.career_best}`
                      : challenge.career_best.toLocaleString()}
                  </div>
                </div>
              ) : (
                <div className="text-[11.5px] text-[var(--text-muted)]">
                  No career best recorded
                </div>
              )}

              {challenge.latest_score !== null && (
                <div className="tabular-nums-ui text-right text-[11.5px] text-[var(--text-muted)]">
                  <div>{challenge.latest_label || "Latest"}</div>
                  <div className="font-medium text-[var(--text-primary)]">
                    {challenge.latest_score.toLocaleString()}
                    {challenge.latest_stages ? ` (${challenge.latest_stages} zones)` : ""}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-[12px] text-[var(--text-muted)]">
              No clears recorded yet
            </div>
          )}

          {scoreRatio !== null && (
            <div
              role="progressbar"
              aria-label={`${challenge.name} latest vs best`}
              aria-valuenow={scoreRatio}
              aria-valuemin={0}
              aria-valuemax={100}
              className={cn(
                "h-1 w-full overflow-hidden rounded-full",
                expanded ? "bg-[var(--bg-recessed)]" : "bg-[var(--bg-elevated)]"
              )}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${scoreRatio}%`,
                  backgroundColor: modeAccent.cssVar,
                  opacity: 0.85,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer toggle (never stretches sibling cards — opens full-width horizontal drawer below) */}
      {hasDetails && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className={cn(
            "btn-press mt-auto flex w-full items-center justify-between border-t border-[var(--border-hairline)] px-4 py-2 text-[11px] transition-colors",
            expanded
              ? "bg-[var(--bg-hover)]/65 font-medium text-[var(--text-primary)]"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          )}
        >
          <span>
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
          <ChevronDown
            aria-hidden="true"
            style={expanded ? { color: modeAccent.cssVar } : undefined}
            className={cn(
              "h-3 w-3 transition-transform duration-200 ease-[var(--ease-out)]",
              expanded ? "rotate-180" : ""
            )}
          />
        </button>
      )}
    </div>
  );
}

function ChallengeClearDrawer({
  challenge,
  rosterMap,
  teamAvatars,
  onClose,
}: {
  challenge: MorimensChallengeCycle;
  rosterMap: Map<string, MorimensAwakener>;
  teamAvatars?: Record<string, string>;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const modeAccent = getChallengeAccent(challenge.id);
  const toSquadMembers = (names: string[]): EndgameSquadMember[] =>
    names.map((name) => {
      const key = name.trim().toLowerCase();
      const match = rosterMap.get(key);
      const iconUrl = match?.mini_url || teamAvatars?.[key] || match?.image_url || null;
      const accentColor = match
        ? getRealmPalette(match.realm).cssVar
        : modeAccent.cssVar;
      return {
        name,
        iconUrl,
        accentColor,
      };
    });

  return (
    <div className="animate-panel-enter surface-card-lifted rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: modeAccent.cssVar }}
          />
          <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
            {challenge.name} —{" "}
            {challenge.stages.length > 0
              ? `${challenge.stages.length} recorded clear${challenge.stages.length === 1 ? "" : "s"}`
              : "Latest team"}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-press inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X aria-hidden="true" className="h-3 w-3" />
          <span>Hide</span>
        </button>
      </div>

      {challenge.stages.length > 0 ? (
        <div
          className={cn(
            challenge.stages.length === 3
              ? "grid grid-cols-1 md:grid-cols-3 gap-3 bg-[var(--bg-recessed)] p-3.5"
              : challenge.stages.length === 1
              ? "grid grid-cols-1 bg-[var(--bg-recessed)] p-3.5"
              : "grid grid-cols-1 md:grid-cols-2 gap-px bg-[var(--border-hairline)]"
          )}
        >
          {challenge.stages.map((st, idx) => (
            <div
              key={`${st.name}-${idx}`}
              className={cn(
                "bg-[var(--bg-surface)] p-3.5 space-y-2.5",
                (challenge.stages.length === 3 || challenge.stages.length === 1) &&
                  "rounded-xl border border-[var(--border-hairline)]"
              )}
            >
              <div className="flex items-baseline justify-between gap-2 text-[12px]">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-medium text-[var(--text-primary)] truncate">
                    {st.name}
                  </span>
                  {st.rec_level !== null && st.rec_level > 0 && (
                    <span className="tabular-nums-ui shrink-0 text-[10.5px] text-[var(--text-subtle)]">
                      Lv. {st.rec_level}
                    </span>
                  )}
                </div>
                <span
                  className="tabular-nums-ui shrink-0 font-semibold"
                  style={{ color: modeAccent.cssVar }}
                >
                  {st.score.toLocaleString()} pts
                </span>
              </div>
              {st.keeper_skill && (
                <div className="inline-flex items-center gap-1.5 rounded bg-[var(--bg-elevated)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                  <span className="text-[var(--text-subtle)]">Posse</span>
                  <span className="text-[var(--text-secondary)]">
                    {st.keeper_skill}
                  </span>
                </div>
              )}
              {st.team.length > 0 && (
                <EndgameSquadStrip
                  members={toSquadMembers(st.team)}
                  layout={challenge.stages.length === 3 ? "row" : "tile"}
                  columns={4}
                  compact
                />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-canvas)]/26 px-4 py-3">
          <div className="flex-1 min-w-[260px]">
            <EndgameSquadStrip
              members={toSquadMembers(challenge.latest_team)}
              columns={4}
              compact
            />
          </div>
          {challenge.keeper_skill && (
            <div className="inline-flex items-center gap-1.5 rounded bg-[var(--bg-elevated)]/85 px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
              <span className="text-[var(--text-subtle)]">Posse</span>
              <span className="text-[var(--text-secondary)]">
                {challenge.keeper_skill}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ===========================
   5. CHRONICLE & CAREER LEDGER
=========================== */

function ChronicleCareerSection({ profile }: { profile: MorimensProfile }) {
  const hasTop = profile.stats.length > 0;
  const hasStory = profile.story.length > 0;
  const hasExtra = profile.extra_progress.length > 0;
  if (!hasTop && !hasStory && !hasExtra) return null;

  return (
    <section className="space-y-2.5">
      <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
        Chronicle &amp; career
      </h3>

      <div className="surface-card rounded-xl overflow-hidden">
        {/* Top band: Unboxed 4-up Highlights */}
        {hasTop && (
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-[var(--border-hairline)] bg-[var(--bg-canvas)]/18">
            {profile.stats.map((st, idx) => (
              <div
                key={st.key || st.label}
                className={cn(
                  "px-4 py-3.5",
                  idx >= 4 && "border-t border-[var(--border-hairline)]",
                  idx % 4 !== 0 && "sm:border-l sm:border-[var(--border-hairline)]"
                )}
              >
                <div className="font-display tabular-nums-ui text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[var(--text-primary)]">
                  {st.value.toLocaleString()}
                </div>
                <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  {st.label}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Lower band: 12-Col Story Chapter Rail + 2-Col Editorial Career Ledger */}
        {(hasStory || hasExtra) && (
          <div
            className={cn(
              "grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)]",
              hasTop ? "border-t border-[var(--border-hairline)]" : ""
            )}
          >
            {hasStory && (
              <div className={cn("p-4", hasExtra ? "lg:col-span-5" : "lg:col-span-12")}>
                <div className="mb-3 text-[12px] font-medium text-[var(--text-secondary)]">
                  Story progression
                </div>
                <div className="relative pl-4 space-y-3.5">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-[3px] top-1.5 bottom-1.5 w-px bg-[var(--border-hairline)]"
                  />
                  {profile.story.map((st) => (
                    <div key={st.key || st.label} className="relative">
                      <span
                        aria-hidden="true"
                        className="absolute -left-[16px] top-[5px] h-[7px] w-[7px] rounded-full bg-[var(--tone-morimens)]"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          {st.label}
                        </span>
                        <span className="font-mono-tech tabular-nums-ui rounded bg-[var(--tone-morimens)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[var(--tone-morimens)]">
                          {st.code}
                        </span>
                      </div>
                      {st.stage && (
                        <div className="mt-0.5 text-[12.5px] text-[var(--text-primary)]">
                          {st.stage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {hasExtra && (
              <div className={cn("p-4", hasStory ? "lg:col-span-7" : "lg:col-span-12")}>
                <div className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
                  Career record
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                  {profile.extra_progress.map((entry) => (
                    <div
                      key={entry.key}
                      className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] py-2"
                    >
                      <span className="text-[12px] text-[var(--text-muted)] truncate">
                        {entry.label}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums-ui shrink-0 text-[12.5px]",
                          entry.value === 0
                            ? "font-normal text-[var(--text-muted)]"
                            : "font-medium text-[var(--text-primary)]"
                        )}
                      >
                        {entry.value.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/* ===========================
   MAIN MORIMENS PROFILE VIEW
=========================== */

export function MorimensProfileView({
  notes,
  accountConnected = null,
  syncing,
  onConnectUid,
  onDisconnect,
  onRefresh,
}: {
  notes: MorimensNotesResponse | null;
  accountConnected?: boolean | null;
  syncing: boolean;
  onConnectUid: (uid: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [uidInput, setUidInput] = useState("");
  const [linking, setLinking] = useState(false);
  const [editingUid, setEditingUid] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [selectedAwakenerKey, setSelectedAwakenerKey] = useState<string | null>(null);
  const [expandedChallengeId, setExpandedChallengeId] = useState<string | null>(null);
  const [rosterSearch, setRosterSearch] = useState("");
  const [realmFilter, setRealmFilter] = useState<(typeof MORIMENS_REALMS)[number]>("All");

  const profile = notes?.profile ?? null;
  const connected = accountConnected === true || Boolean(notes?.connected);
  const showDisconnectedLinker =
    editingUid || (accountConnected === false && !connected && !syncing);

  const handleLink = async () => {
    const trimmed = uidInput.trim();
    if (!trimmed) return;
    setLinking(true);
    try {
      await onConnectUid(trimmed);
      setUidInput("");
      setEditingUid(false);
    } finally {
      setLinking(false);
    }
  };

  const handleCopyUid = (uid: string) => {
    navigator.clipboard.writeText(uid).then(() => {
      setCopiedUid(true);
      toast.success(`Copied UID ${uid}`);
      setTimeout(() => setCopiedUid(false), 1800);
    });
  };

  const displayedAwakeners = useMemo(() => {
    const list: Array<{
      key: string;
      label: string;
      isShowcase: boolean;
      unit: MorimensAwakener;
    }> = [];
    if (profile?.showcase) {
      list.push({
        key: `showcase-${profile.showcase.id}`,
        label: "Showcase",
        isShowcase: true,
        unit: profile.showcase,
      });
    }
    if (profile?.teams) {
      profile.teams.forEach((unit, idx) => {
        list.push({
          key: `team-${idx}-${unit.id}`,
          label: `Team ${idx + 1}`,
          isShowcase: false,
          unit,
        });
      });
    }
    return list;
  }, [profile]);

  const rosterMap = useMemo(() => {
    const map = new Map<string, MorimensAwakener>();
    for (const entry of displayedAwakeners) {
      const k = entry.unit.name.trim().toLowerCase();
      if (!map.has(k)) map.set(k, entry.unit);
    }
    return map;
  }, [displayedAwakeners]);

  const showcaseEntry = displayedAwakeners.find((a) => a.isShowcase) ?? null;
  const teamEntries = displayedAwakeners.filter((a) => !a.isShowcase);
  const showRosterFilters = teamEntries.length > 5;
  const filteredTeamEntries = useMemo(() => {
    if (!showRosterFilters) return teamEntries;
    const q = rosterSearch.trim().toLowerCase();
    return teamEntries.filter(({ unit }) => {
      if (
        realmFilter !== "All" &&
        unit.realm.trim().toLowerCase() !== realmFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        q &&
        !unit.name.toLowerCase().includes(q) &&
        !unit.realm.toLowerCase().includes(q) &&
        !unit.role.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [showRosterFilters, teamEntries, rosterSearch, realmFilter]);
  const selectedAwakener =
    displayedAwakeners.find((a) => a.key === selectedAwakenerKey) ?? null;

  return (
    <div className="mt-4 space-y-5 pb-6">
      {/* Inline UID Linker when disconnected or switching UID */}
      {showDisconnectedLinker && (
        <section className="surface-card-lifted rounded-xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                {editingUid ? "Switch Morimens UID" : "Link your Morimens account"}
              </h2>
              <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                Enter your in-game UID or paste an{" "}
                <span className="font-mono-tech text-[var(--text-secondary)]">
                  eremora.com/u/&lt;uid&gt;
                </span>{" "}
                link to display your Awakeners, Enlightenment builds, career records, and D-Zone progress.
              </p>
            </div>
            {editingUid && (
              <button
                type="button"
                aria-label="Cancel switching UID"
                onClick={() => setEditingUid(false)}
                className="btn-press inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                title="Cancel"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={uidInput}
              onChange={(e) => setUidInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleLink();
              }}
              aria-label="Morimens UID or Eremora URL"
              placeholder="e.g. 101498467 or https://eremora.com/u/101498467"
              className="font-mono-tech h-9 flex-1 min-w-[240px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
            />
            <button
              type="button"
              disabled={linking || !uidInput.trim()}
              onClick={handleLink}
              className="btn-press btn-tactile inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--btn-primary-bg)] px-4 text-[12.5px] font-medium text-[var(--btn-primary-text)] hover:bg-[var(--btn-primary-hover)] disabled:opacity-40"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{linking ? "Fetching…" : "Link UID"}</span>
            </button>
          </div>
        </section>
      )}

      {/* Error State when connected but Eremora fetch failed */}
      {connected && !profile && notes?.error && (
        <section className="surface-card rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-[var(--tone-error)]">
              Could not sync Eremora profile
            </div>
            <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {notes.error}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={syncing}
              onClick={onRefresh}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <RefreshCw
                aria-hidden="true"
                className={cn("h-3 w-3", syncing ? "animate-spin" : "")}
              />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingUid(true)}
              className="btn-press inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <span>Change UID</span>
            </button>
          </div>
        </section>
      )}

      {/* Loading state when connected & fetching first time */}
      {connected && !profile && !notes?.error && (
        <ProfileSkeleton endgameCols={3} rosterCols={4} />
      )}

      {/* Full Connected Occult Tarot Dossier */}
      {profile && (
        <>
          <KeeperHeaderCard
            profile={profile}
            copiedUid={copiedUid}
            onCopyUid={handleCopyUid}
            onToggleSwitchUid={() => setEditingUid((v) => !v)}
            onDisconnect={() => onDisconnect()}
          />

          {/* 2. Asymmetric Showcase Spotlight + 2x2 Displayed Team Stage */}
          {displayedAwakeners.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Keeper roster
                </h3>
                {selectedAwakener ? (
                  <button
                    type="button"
                    onClick={() => setSelectedAwakenerKey(null)}
                    className="btn-press text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Inspecting {selectedAwakener.unit.name} — clear
                  </button>
                ) : (
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Select an Awakener to inspect Enlightenment &amp; skill deck
                  </span>
                )}
              </div>

              {showcaseEntry && (
                <SpotlightAwakenerCard
                  unit={showcaseEntry.unit}
                  isSelected={selectedAwakenerKey === showcaseEntry.key}
                  onSelect={() =>
                    setSelectedAwakenerKey(
                      selectedAwakenerKey === showcaseEntry.key
                        ? null
                        : showcaseEntry.key
                    )
                  }
                />
              )}

              {teamEntries.length > 0 && (
                <div className="space-y-2.5">
                  {showRosterFilters && (
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="relative flex-1 min-w-[180px] max-w-[260px]">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
                        />
                        <input
                          type="text"
                          value={rosterSearch}
                          onChange={(e) => setRosterSearch(e.target.value)}
                          placeholder="Search Awakeners…"
                          aria-label="Search Morimens Awakeners"
                          className="h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] pl-8 pr-3 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-subtle)] focus:border-[var(--border-strong)]"
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {MORIMENS_REALMS.map((r) => {
                          const active = realmFilter === r;
                          const pal = r === "All" ? null : getRealmPalette(r);
                          return (
                            <button
                              key={r}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setRealmFilter(r)}
                              style={
                                active && pal
                                  ? {
                                      backgroundColor: `color-mix(in srgb, ${pal.cssVar} 16%, transparent)`,
                                      color: pal.cssVar,
                                    }
                                  : undefined
                              }
                              className={cn(
                                "btn-press inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-[background-color,color] duration-150",
                                active
                                  ? pal
                                    ? "font-medium"
                                    : "bg-[var(--bg-hover)] font-medium text-[var(--text-primary)]"
                                  : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                              )}
                            >
                              {pal && (
                                <span
                                  aria-hidden="true"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: pal.cssVar }}
                                />
                              )}
                              <span>{r}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {filteredTeamEntries.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                      {filteredTeamEntries.map((entry) => (
                        <TeamAwakenerCard
                          key={entry.key}
                          unit={entry.unit}
                          slotLabel={entry.label}
                          isSelected={selectedAwakenerKey === entry.key}
                          onSelect={() =>
                            setSelectedAwakenerKey(
                              selectedAwakenerKey === entry.key ? null : entry.key
                            )
                          }
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="surface-strip flex items-center justify-between rounded-xl px-4 py-4 text-[12px] text-[var(--text-muted)]">
                      <span>No Awakeners match the current filters.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setRealmFilter("All");
                          setRosterSearch("");
                        }}
                        className="btn-press text-[var(--text-primary)] underline-offset-2 hover:underline"
                      >
                        Reset filters
                      </button>
                    </div>
                  )}
                </div>
              )}

              {selectedAwakener && (
                <AwakenerDetailPanel
                  unit={selectedAwakener.unit}
                  slotLabel={selectedAwakener.label}
                  onClose={() => setSelectedAwakenerKey(null)}
                />
              )}
            </section>
          )}

          {/* 3. Atmospheric Challenges & Cycles (compact equal-height row + full-width clear drawer below) */}
          {profile.challenges.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                  Challenges &amp; cycles
                </h3>
                <button
                  type="button"
                  onClick={() => openExternal(`${profile.eremora_url}/challenges/dzone`)}
                  className="btn-press inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <span>Full clear logs on Eremora</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
                {profile.challenges.map((ch) => (
                  <ChallengeCard
                    key={ch.id}
                    challenge={ch}
                    expanded={expandedChallengeId === ch.id}
                    onToggle={() =>
                      setExpandedChallengeId(
                        expandedChallengeId === ch.id ? null : ch.id
                      )
                    }
                  />
                ))}
              </div>

              {(() => {
                const activeChallenge = profile.challenges.find(
                  (c) =>
                    c.id === expandedChallengeId &&
                    (c.stages.length > 0 || c.latest_team.length > 0)
                );
                return activeChallenge ? (
                  <ChallengeClearDrawer
                    challenge={activeChallenge}
                    rosterMap={rosterMap}
                    teamAvatars={profile.team_avatars}
                    onClose={() => setExpandedChallengeId(null)}
                  />
                ) : null;
              })()}
            </section>
          )}

          {/* 4. Unified Chronicle & Career Ledger */}
          <ChronicleCareerSection profile={profile} />
        </>
      )}

      {/* 5. Quiet Bottom Colophon Footnote (keeps above-the-fold focused on Keeper dossier) */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-2">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>
            Launcher &amp; profile viewer only — automated runners are disabled to respect Morimens&apos; anti-script policy.
          </span>
        </span>
        <button
          type="button"
          onClick={() => openExternal("https://eremora.com")}
          className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <span>Read-only UID data via Eremora</span>
          <ExternalLink className="h-3 w-3" />
        </button>
      </footer>
    </div>
  );
}
