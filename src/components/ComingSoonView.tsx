import { openUrl } from "@tauri-apps/plugin-opener";
import { motion } from "motion/react";
import { ExternalLink, Check, Monitor, Layers, Cpu } from "./icons";
import { BrailleArtCanvas, type BrailleMotif } from "./BrailleArtCanvas";
import { DitherTexture } from "./DitherTexture";
import { gentleEase } from "../lib/motion";
import { isTauriEnv } from "../lib/tauri";
import {
  COMING_SOON_GAMES,
  type ComingSoonGameId,
  type ComingSoonGameMeta,
} from "../lib/utils";

function motifForComingSoon(_id: ComingSoonGameId): BrailleMotif {
  return "fgo";
}

interface ComingSoonViewProps {
  gameId: ComingSoonGameId;
}

export function ComingSoonView({ gameId }: ComingSoonViewProps) {
  const meta = (COMING_SOON_GAMES as Record<string, ComingSoonGameMeta>)[gameId];
  if (!meta) return null;

  const handleOpenRepo = async () => {
    const url = meta.repoUrl;
    if (!url) return;
    try {
      if (isTauriEnv()) {
        await openUrl(url);
      } else {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: gentleEase }}
      className="flex-1 overflow-y-auto px-7 py-6"
    >
      {/* Atmospheric Braille Hero Banner with subtle game-specific accent glow */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[var(--bg-banner)] min-h-[214px] flex items-center shadow-[inset_0_1px_0_var(--surface-highlight)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 58% 95% at 6% 14%, ${meta.accent}18, transparent 70%)`,
          }}
        />

        <div
          className="absolute inset-y-0 right-0 w-[74%]"
          style={{
            maskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent 0%, rgba(0,0,0,0.45) 26%, black 58%)",
          }}
        >
          <BrailleArtCanvas
            anchor="center"
            motif={motifForComingSoon(gameId)}
            density="banner"
            className="h-full w-full"
          />
        </div>

        <div className="relative z-10 p-6 max-w-[460px]">
          {/* Telemetry chip matching active GameDetailView */}
          <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 shadow-sm">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: meta.accent }}
              />
              <Cpu className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
              <span>{meta.botName}</span>
            </span>
            <span className="w-px self-stretch bg-[var(--border-hairline)]" />
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
              style={{
                backgroundColor: `${meta.accent}16`,
                color: meta.accent,
              }}
            >
              <span>Coming soon</span>
            </span>
          </div>

          <h1 className="mt-3 text-[26px] font-medium tracking-[-0.03em] text-[var(--text-primary)]">
            {meta.name}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-muted)] leading-relaxed">
            {meta.tagline}
          </p>

          <div className="mt-5 flex items-center gap-2.5">
            {meta.repoUrl && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={handleOpenRepo}
                style={{
                  backgroundColor: meta.accent,
                  color: "#131215",
                }}
                className="btn-tactile inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-medium transition-all hover:brightness-105"
              >
                <span>View on GitHub</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </motion.button>
            )}
            <button
              type="button"
              disabled
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 px-3.5 text-[12.5px] font-medium text-[var(--text-subtle)] cursor-not-allowed"
            >
              {meta.launcherOnly ? "Companion profile planned" : "Integration planned"}
            </button>
          </div>
        </div>
      </div>

      {/* Details grid */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-4 pb-6">
        <section className="surface-card relative overflow-hidden lg:col-span-3 rounded-xl p-5">
          <div
            aria-hidden="true"
            className="chrome-dither pointer-events-none absolute right-0 top-0 h-32 w-48 opacity-30"
            style={{
              maskImage:
                "radial-gradient(ellipse 85% 80% at 100% 0%, black 0%, transparent 75%)",
              WebkitMaskImage:
                "radial-gradient(ellipse 85% 80% at 100% 0%, black 0%, transparent 75%)",
            }}
          />
          <div className="relative z-10">
            <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
              {meta.launcherOnly ? "Planned companion support" : "Planned automation"}
            </h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              {meta.description}
            </p>

            <ul className="mt-4 space-y-2">
              {meta.features.map((feat) => (
                <li
                  key={feat}
                  className="flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]"
                >
                  <span
                    className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full"
                    style={{
                      color: meta.accent,
                      backgroundColor: `${meta.accent}18`,
                    }}
                  >
                    <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                  </span>
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="surface-card surface-dot-grid lg:col-span-2 rounded-xl border border-white/[0.07] p-5 space-y-4">
          <h2 className="relative z-10 text-[14px] font-medium text-[var(--text-primary)]">
            Integration profile
          </h2>

          <div className="relative z-10 space-y-3 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
              <span className="flex items-center gap-2 text-[var(--text-subtle)]">
                <Layers className="h-3.5 w-3.5" />
                <span>{meta.launcherOnly ? "Mode" : "Framework"}</span>
              </span>
              <span className="font-mono-tech text-[var(--text-primary)]">
                {meta.framework}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
              <span className="flex items-center gap-2 text-[var(--text-subtle)]">
                <Monitor className="h-3.5 w-3.5" />
                <span>Platforms</span>
              </span>
              <span className="text-[var(--text-primary)]">{meta.platforms}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-subtle)]">Status</span>
              <span className="status-pill-subtle bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: meta.accent }}
                />
                <span>Roadmap</span>
              </span>
            </div>
          </div>

          {/* Stylized ASCII telemetry standby preview */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] mb-2">
              <span>
                {meta.launcherOnly
                  ? "Upcoming playtime & profile telemetry"
                  : "Upcoming run telemetry & captures"}
              </span>
              <span className="font-mono-tech text-[10.5px]">
                Standby
              </span>
            </div>
            <div className="relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] px-3.5 py-4 text-center">
              <DitherTexture
                variant="sidebar"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full opacity-75"
              />
              <pre
                aria-hidden="true"
                className="font-mono-tech relative z-10 m-0 select-none text-[10px] leading-[1.35] text-[var(--text-subtle)] opacity-80"
              >
{`  ┌──────── ✦ TELEMETRY ────────┐
  │  ·  ∘  awaiting adapter  ∘  │
  │  ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄  │
  └─────────────────────────────┘`}
              </pre>
            </div>
          </div>
        </section>
      </div>
    </motion.div>
  );
}
