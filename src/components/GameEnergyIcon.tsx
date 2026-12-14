import type { CSSProperties } from "react";
import type { GameId } from "../lib/utils";

export interface GameEnergyIconProps {
  gameId: GameId;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

/**
 * Per-game energy / stamina iconography rendered as crisp 24x24 inline SVGs
 * using `currentColor` so they inherit each game's accent color seamlessly in
 * dark and light themes at small sizes (13px–16px).
 */
export function GameEnergyIcon({
  gameId,
  className,
  style,
  title,
}: GameEnergyIconProps) {
  switch (gameId) {
    case "GenshinImpact":
      // Original Resin: filled crescent moon cradling a 4-point star
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M10.79 3.02 A9.5 9.5 0 1 0 20.98 13.21 A7.8 7.8 0 1 1 10.79 3.02 Z"
            fill="currentColor"
          />
          <path
            d="M15.6 3.8 Q15.6 8.4 20.2 8.4 Q15.6 8.4 15.6 13.0 Q15.6 8.4 11.0 8.4 Q15.6 8.4 15.6 3.8 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "StarRail":
      // Trailblaze Power: 4-point astral compass crystal encircled by a tilted orbital ring
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <ellipse
            cx="12"
            cy="12"
            rx="10"
            ry="4.2"
            transform="rotate(-30 12 12)"
            stroke="currentColor"
            strokeWidth="1.85"
          />
          <path
            d="M12 2.4 L14.1 9.5 L20.4 12 L14.1 14.5 L12 21.6 L9.9 14.5 L3.6 12 L9.9 9.5 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "ZenlessZoneZero":
      // Battery Charge: chunky angled energy cell with terminal cap and 3 diagonal charge bars
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <g transform="rotate(-15 12 12)">
            <rect
              x="3.0"
              y="6.4"
              width="15.4"
              height="11.2"
              rx="2.4"
              stroke="currentColor"
              strokeWidth="2.05"
            />
            <rect
              x="19.2"
              y="9.3"
              width="2.3"
              height="5.4"
              rx="0.95"
              fill="currentColor"
            />
            <path
              d="M5.45 15.0 L6.65 9.0 H8.75 L7.55 15.0 Z M9.05 15.0 L10.25 9.0 H12.35 L11.15 15.0 Z M12.65 15.0 L13.85 9.0 H15.95 L14.75 15.0 Z"
              fill="currentColor"
            />
          </g>
        </svg>
      );

    case "Arknights":
      // Sanity: Rhodes Island hexagonal prism housing a sharp stylized lightning core
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <polygon
            points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M13.1 5.6 L8.1 12.7 H11.8 L10.9 18.4 L15.9 11.3 H12.2 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "Endfield":
      // Sanity: industrial chamfered power-cell with dual-chevron energy core
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M7.0 3.0 H17.0 L20.2 6.2 V17.8 L17.0 21.0 H7.0 L3.8 17.8 V6.2 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 11.3 L12 6.8 L16.5 11.3 L15.2 12.6 L12 9.4 L8.8 12.6 Z M7.5 15.7 L12 11.2 L16.5 15.7 L15.2 17.0 L12 13.8 L8.8 17.0 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "Nikke":
      // Outpost Defense: tactical shield with inner star & chevron emblem
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M12 2.4 L19.6 5.4 V11.4 C19.6 16.1 16.3 19.6 12 21.5 C7.7 19.6 4.4 16.1 4.4 11.4 V5.4 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M12 6.7 L13.0 8.5 L14.8 9.2 L13.0 9.9 L12 11.7 L11.0 9.9 L9.2 9.2 L11.0 8.5 Z"
            fill="currentColor"
          />
          <path
            d="M8.2 13.4 L12 16.8 L15.8 13.4 L14.6 12.1 L12 14.4 L9.4 12.1 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "Morimens":
      // Phantasmal Energy: occult vertical mystic diamond eye
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M12 2.4 C16.6 6.2 19.4 9.3 19.4 12 C19.4 14.7 16.6 17.8 12 21.6 C7.4 17.8 4.6 14.7 4.6 12 C4.6 9.3 7.4 6.2 12 2.4 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M12 7.3 L14.9 12 L12 16.7 L9.1 12 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "WutheringWaves":
      // Waveplate: resonant crystal diamond plate housing a frequency waveform pulse
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M12 2.4 L21.6 12 L12 21.6 L2.4 12 Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M6.4 12 H8.9 L10.6 8.1 L13.4 15.9 L15.1 12 H17.6"
            stroke="currentColor"
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "FateGrandOrder":
      // Chaldea AP / Saint Quartz & Golden Apple sigil: octagonal Saint Quartz prism with inner 4-point Chaldea star
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M12 2.3 L18.9 5.5 L21.7 12 L18.9 18.5 L12 21.7 L5.1 18.5 L2.3 12 L5.1 5.5 Z"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinejoin="round"
          />
          <path
            d="M12 5.4 L14.1 9.9 L18.6 12 L14.1 14.1 L12 18.6 L9.9 14.1 L5.4 12 L9.9 9.9 Z"
            fill="currentColor"
          />
        </svg>
      );

    case "SilverPalace":
      // Victorian pocket-watch sigil: crown bow, circular dial, and 10:10 watch hands
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className={className}
          style={style}
        >
          {title ? <title>{title}</title> : null}
          <path
            d="M9.6 3.0 H14.4 M12 3.0 V5.2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle
            cx="12"
            cy="13.2"
            r="7.8"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path
            d="M9.2 10.6 L12 13.2 L15.6 10.9"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="13.2" r="1.25" fill="currentColor" />
        </svg>
      );
  }
}
