import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Check, Sparkles, Monitor, Layers, Cpu } from "lucide-react";
import arknightsImg from "../assets/arknights.png";
import endfieldImg from "../assets/endfield.png";
import fgoImg from "../assets/fgo.png";
import wuwaImg from "../assets/wuwa.png";
import nikkeImg from "../assets/nikke.png";
import { BrailleArtCanvas, type BrailleMotif } from "./BrailleArtCanvas";
import { DitherTexture } from "./DitherTexture";
import { isTauriEnv } from "../lib/tauri";
import { COMING_SOON_GAMES, type ComingSoonGameId } from "../lib/utils";

function motifForComingSoon(id: ComingSoonGameId): BrailleMotif {
  switch (id) {
    case "Arknights":
      return "arknights";
    case "Endfield":
      return "endfield";
    case "FateGrandOrder":
      return "fgo";
    case "WutheringWaves":
      return "wuwa";
    case "Nikke":
      return "nikke";
  }
}

interface ComingSoonViewProps {
  gameId: ComingSoonGameId;
}

export function ComingSoonView({ gameId }: ComingSoonViewProps) {
  const meta = COMING_SOON_GAMES[gameId];

  const handleOpenRepo = async () => {
    try {
      if (isTauriEnv()) {
        await openUrl(meta.repoUrl);
      } else {
        window.open(meta.repoUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      window.open(meta.repoUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-7 py-6 animate-panel-enter">
      {/* Atmospheric Braille Hero Banner with subtle game-specific accent glow */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-banner)] min-h-[214px] flex items-center">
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
            imageSrc={
              gameId === "Arknights"
                ? arknightsImg
                : gameId === "Endfield"
                ? endfieldImg
                : gameId === "FateGrandOrder"
                ? fgoImg
                : gameId === "WutheringWaves"
                ? wuwaImg
                : gameId === "Nikke"
                ? nikkeImg
                : undefined
            }
            anchor="center"
            motif={motifForComingSoon(gameId)}
            density="banner"
            className="h-full w-full"
          />
        </div>

        <div className="relative z-10 p-6 max-w-[460px]">
          {/* Split hardware-telemetry chip matching active GameDetailView */}
          <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)]/88 shadow-md backdrop-blur-md">
            <span
              aria-hidden="true"
              className="w-[3px] shrink-0"
              style={{ backgroundColor: meta.accent }}
            />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium tracking-[-0.01em] text-[var(--text-primary)]">
              <Cpu className="h-3 w-3 shrink-0" style={{ color: meta.accent }} />
              <span>{meta.botName}</span>
            </span>
            <span className="w-px self-stretch bg-[var(--border-hairline)]" />
            <span
              className="font-mono-tech inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.07em]"
              style={{
                backgroundColor: `${meta.accent}16`,
                color: meta.accent,
              }}
            >
              <Sparkles className="h-2.5 w-2.5 shrink-0" />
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
            <button
              type="button"
              onClick={handleOpenRepo}
              style={{
                backgroundColor: meta.accent,
                color: "#111110",
              }}
              className="btn-press inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-medium hover:brightness-110"
            >
              <span>View on GitHub</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3.5 text-[12.5px] font-medium text-[var(--text-subtle)] cursor-not-allowed"
            >
              Integration planned
            </button>
          </div>
        </div>
      </div>

      {/* Details grid */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-5 gap-4 pb-6">
        <section className="lg:col-span-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              className="h-3 w-[2.5px] rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>Planned automation</span>
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
            {meta.description}
          </p>

          <ul className="mt-4 space-y-2.5">
            {meta.features.map((feat) => (
              <li
                key={feat}
                className="flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]"
              >
                <span
                  className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                  style={{
                    color: meta.accent,
                    borderColor: `${meta.accent}44`,
                    backgroundColor: `${meta.accent}14`,
                  }}
                >
                  <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                </span>
                <span>{feat}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
          <h2 className="flex items-center gap-2 text-[14px] font-medium text-[var(--text-primary)]">
            <span
              className="h-3 w-[2.5px] rounded-full"
              style={{ backgroundColor: meta.accent }}
            />
            <span>Integration profile</span>
          </h2>

          <div className="space-y-3 text-[12.5px]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
              <span className="flex items-center gap-2 text-[var(--text-subtle)]">
                <Layers className="h-3.5 w-3.5" />
                <span>Framework</span>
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
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                Roadmap
              </span>
            </div>
          </div>

          {/* Stylized ASCII telemetry standby preview */}
          <div className="pt-2">
            <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] mb-2">
              <span>Upcoming run telemetry &amp; captures</span>
              <span className="font-mono-tech text-[10px] uppercase tracking-[0.06em]">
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
    </div>
  );
}
