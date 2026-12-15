import type { CSSProperties } from "react";

export interface GenshinElementIconProps {
  element: string;
  className?: string;
  style?: CSSProperties;
}

export interface HsrElementIconProps {
  element: string;
  className?: string;
  style?: CSSProperties;
}

export interface ZzzAttributeIconProps {
  attribute: string;
  className?: string;
  style?: CSSProperties;
}

function normalizeKey(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function FallbackElementGlyph({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      style={style}
    >
      <path
        d="M12 2.6 L21.4 12 L12 21.4 L2.6 12 Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.6 L16.4 12 L12 16.4 L7.6 12 Z"
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * Genshin Impact elemental emblems rendered as crisp 24x24 inline SVGs using
 * `currentColor`, tuned for clean silhouettes at 12px–16px.
 */
export function GenshinElementIcon({
  element,
  className,
  style,
}: GenshinElementIconProps) {
  const key = normalizeKey(element);

  if (key.includes("pyro")) {
    // Iconic Genshin curved teardrop flame with inner flame core
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12.4 1.8 C12.9 5.2 16.5 7.4 18.5 10.6 C20.1 13.1 20.1 16.6 18.0 19.2 C16.4 21.1 14.3 22.0 12.0 22.0 C9.0 22.0 6.4 20.4 5.0 17.8 C3.6 15.1 4.0 11.4 6.2 8.6 C6.6 10.2 7.3 10.9 8.2 11.0 C7.6 7.8 9.6 4.2 12.4 1.8 Z M12.1 8.8 C10.1 11.3 8.2 13.3 8.2 15.7 C8.2 17.9 9.9 19.4 12.1 19.4 C14.3 19.4 16.0 17.9 16.0 15.7 C16.0 13.4 14.0 11.2 12.1 8.8 Z"
          fill="currentColor"
        />
        <path
          d="M12.1 11.8 C11.1 13.3 10.4 14.4 10.4 15.7 C10.4 16.7 11.2 17.4 12.1 17.4 C13.0 17.4 13.8 16.7 13.8 15.7 C13.8 14.4 13.1 13.3 12.1 11.8 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("hydro")) {
    // Iconic Genshin triple-wave / faceted water droplet crest
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2.0 C12 2.0 16.3 8.0 16.3 12.2 C16.3 14.6 14.4 16.5 12 16.5 C9.6 16.5 7.7 14.6 7.7 12.2 C7.7 8.0 12 2.0 12 2.0 Z M12 7.2 L13.9 11.7 C13.9 12.9 13.0 13.8 12 13.8 C11.0 13.8 10.1 12.9 10.1 11.7 Z"
          fill="currentColor"
        />
        <path
          d="M5.4 9.0 C3.6 10.8 2.6 13.0 3.0 15.6 C3.5 18.8 6.4 21.1 10.6 21.8 C8.5 20.1 7.0 18.4 6.2 16.2 C5.4 13.9 5.3 11.5 5.4 9.0 Z"
          fill="currentColor"
        />
        <path
          d="M18.6 9.0 C20.4 10.8 21.4 13.0 21.0 15.6 C20.5 18.8 17.6 21.1 13.4 21.8 C15.5 20.1 17.0 18.4 17.8 16.2 C18.6 13.9 18.7 11.5 18.6 9.0 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("anemo")) {
    // Iconic Genshin 3-wing swirling wind emblem
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M8.9 9.2 C7.8 6.2 9.4 2.5 13.6 2.2 C16.3 2.0 18.6 3.5 19.7 5.8 C17.5 4.8 15.1 4.9 13.3 6.2 C12.0 7.1 11.4 8.0 11.1 8.8 C10.3 9.2 9.5 9.4 8.9 9.2 Z"
          fill="currentColor"
        />
        <path
          d="M8.9 9.2 C7.8 6.2 9.4 2.5 13.6 2.2 C16.3 2.0 18.6 3.5 19.7 5.8 C17.5 4.8 15.1 4.9 13.3 6.2 C12.0 7.1 11.4 8.0 11.1 8.8 C10.3 9.2 9.5 9.4 8.9 9.2 Z"
          fill="currentColor"
          transform="rotate(120 12 12)"
        />
        <path
          d="M8.9 9.2 C7.8 6.2 9.4 2.5 13.6 2.2 C16.3 2.0 18.6 3.5 19.7 5.8 C17.5 4.8 15.1 4.9 13.3 6.2 C12.0 7.1 11.4 8.0 11.1 8.8 C10.3 9.2 9.5 9.4 8.9 9.2 Z"
          fill="currentColor"
          transform="rotate(240 12 12)"
        />
        <circle cx="12" cy="12" r="2.1" fill="currentColor" />
      </svg>
    );
  }

  if (key.includes("electro")) {
    // Iconic Genshin stylized lightning crest / mitsudomoe spark
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M11.4 2.3 C6.3 2.6 2.4 6.9 2.4 12.2 C2.4 17.6 6.8 21.8 12.3 21.8 C16.4 21.8 19.8 19.3 21.0 15.6 C21.2 14.7 21.3 13.7 21.2 12.7 C19.8 15.4 17.4 17.6 14.3 18.3 C10.1 19.2 6.0 16.5 5.4 12.3 C4.9 8.7 7.1 5.3 10.4 4.1 C10.9 3.5 11.2 2.9 11.4 2.3 Z"
          fill="currentColor"
        />
        <path
          d="M17.8 2.4 L9.2 11.0 H13.4 L10.6 16.4 L18.6 8.4 H14.4 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("dendro")) {
    // Iconic Genshin heart-shaped botanical leaf with central vein
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 6.2 C10.2 3.5 6.8 3.2 4.7 5.5 C2.5 7.9 2.9 11.9 5.5 15.0 L12 22.0 L18.5 15.0 C21.1 11.9 21.5 7.9 19.3 5.5 C17.2 3.2 13.8 3.5 12 6.2 Z M10.7 8.4 C9.1 6.7 6.5 7.4 6.4 9.7 C6.3 12.1 8.3 14.7 10.7 16.8 Z M13.3 8.4 C14.9 6.7 17.5 7.4 17.6 9.7 C17.7 12.1 15.7 14.7 13.3 16.8 Z"
          fill="currentColor"
        />
        <path
          d="M11.1 6.6 C11.1 4.2 12.3 2.4 14.4 1.8 C13.6 3.5 13.1 4.8 12.9 6.6 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("cryo")) {
    // Iconic Genshin 6-point crystalline frost star / snowflake
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 7.0 L16.33 9.5 V14.5 L12 17.0 L7.67 14.5 V9.5 Z M12 9.6 L14.08 10.8 V13.2 L12 14.4 L9.92 13.2 V10.8 Z"
          fill="currentColor"
        />
        <path d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z" fill="currentColor" />
        <path
          d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z"
          fill="currentColor"
          transform="rotate(60 12 12)"
        />
        <path
          d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z"
          fill="currentColor"
          transform="rotate(120 12 12)"
        />
        <path
          d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z"
          fill="currentColor"
          transform="rotate(180 12 12)"
        />
        <path
          d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z"
          fill="currentColor"
          transform="rotate(240 12 12)"
        />
        <path
          d="M12 1.8 L14.1 5.3 L12.9 7.6 H11.1 L9.9 5.3 Z"
          fill="currentColor"
          transform="rotate(300 12 12)"
        />
      </svg>
    );
  }

  if (key.includes("geo")) {
    // Iconic Genshin faceted diamond pillar / hexagonal crystal
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path d="M12 7.2 L15.6 12 L12 16.8 L8.4 12 Z" fill="currentColor" />
        <path
          d="M12 1.8 L18.2 8.0 L16.4 9.7 L12 5.2 L7.6 9.7 L5.8 8.0 Z"
          fill="currentColor"
        />
        <path
          d="M12 22.2 L18.2 16.0 L16.4 14.3 L12 18.8 L7.6 14.3 L5.8 16.0 Z"
          fill="currentColor"
        />
        <path d="M3.4 12 L6.2 9.6 V14.4 Z" fill="currentColor" />
        <path d="M20.6 12 L17.8 9.6 V14.4 Z" fill="currentColor" />
      </svg>
    );
  }

  return <FallbackElementGlyph className={className} style={style} />;
}

/**
 * Honkai: Star Rail combat-type emblems rendered as crisp 24x24 inline SVGs
 * using `currentColor`, tuned for clean silhouettes at 12px–16px.
 */
export function HsrElementIcon({
  element,
  className,
  style,
}: HsrElementIconProps) {
  const key = normalizeKey(element);

  if (key.includes("physical")) {
    // Iconic HSR dynamic impact slash / 3-spoke force burst
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M11.5 9.8 C12.4 6.6 13.9 3.9 16.2 2.3 C18.6 4.8 20.2 7.9 20.6 11.2 L14.3 11.5 C13.8 10.5 12.8 9.9 11.5 9.8 Z"
          fill="currentColor"
        />
        <path
          d="M11.5 9.8 C12.4 6.6 13.9 3.9 16.2 2.3 C18.6 4.8 20.2 7.9 20.6 11.2 L14.3 11.5 C13.8 10.5 12.8 9.9 11.5 9.8 Z"
          fill="currentColor"
          transform="rotate(120 12 12)"
        />
        <path
          d="M11.5 9.8 C12.4 6.6 13.9 3.9 16.2 2.3 C18.6 4.8 20.2 7.9 20.6 11.2 L14.3 11.5 C13.8 10.5 12.8 9.9 11.5 9.8 Z"
          fill="currentColor"
          transform="rotate(240 12 12)"
        />
      </svg>
    );
  }

  if (key.includes("fire")) {
    // Iconic HSR sharp twin-lick flame emblem
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M13.2 1.8 C14.5 5.4 18.2 8.0 19.4 12.4 C20.3 15.6 19.0 19.2 16.2 21.0 C14.8 21.8 13.4 22.1 11.8 22.1 C8.5 22.1 5.6 19.8 4.7 16.5 C3.9 13.4 4.8 9.4 6.8 6.2 C7.3 8.2 8.2 9.6 9.4 10.4 C9.3 6.8 10.9 3.8 13.2 1.8 Z M12.6 10.4 C11.1 12.6 9.5 14.2 9.5 16.2 C9.5 17.9 10.7 19.2 12.2 19.2 C13.9 19.2 15.1 17.8 15.1 15.9 C15.1 14.0 13.8 12.3 12.6 10.4 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("ice")) {
    // Iconic HSR crisp geometric 6-axis crystal snowflake
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M12 2.2 V21.8"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M12 2.2 V21.8"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          transform="rotate(60 12 12)"
        />
        <path
          d="M12 2.2 V21.8"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          transform="rotate(120 12 12)"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="rotate(60 12 12)"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="rotate(120 12 12)"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="rotate(180 12 12)"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="rotate(240 12 12)"
        />
        <path
          d="M9.8 4.8 L12 6.9 L14.2 4.8"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          transform="rotate(300 12 12)"
        />
        <polygon
          points="12,9.0 14.6,10.5 14.6,13.5 12,15.0 9.4,13.5 9.4,10.5"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("lightning") || key.includes("thunder")) {
    // Iconic HSR bold jagged lightning bolt
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M15.4 1.8 L5.2 12.6 H11.2 L8.4 22.2 L19.0 10.8 H13.0 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("wind")) {
    // Iconic HSR swirling twin-crescent gale vortex
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M3.0 11.5 C3.2 6.0 7.7 2.2 13.4 2.4 C17.1 2.5 19.8 4.6 21.0 7.6 C18.1 5.8 14.8 5.5 11.8 6.7 C9.2 7.8 7.6 9.7 7.0 12.0 C5.8 11.4 4.3 11.2 3.0 11.5 Z"
          fill="currentColor"
        />
        <path
          d="M3.0 11.5 C3.2 6.0 7.7 2.2 13.4 2.4 C17.1 2.5 19.8 4.6 21.0 7.6 C18.1 5.8 14.8 5.5 11.8 6.7 C9.2 7.8 7.6 9.7 7.0 12.0 C5.8 11.4 4.3 11.2 3.0 11.5 Z"
          fill="currentColor"
          transform="rotate(180 12 12)"
        />
        <circle cx="12" cy="12" r="2.3" fill="currentColor" />
      </svg>
    );
  }

  if (key.includes("quantum")) {
    // Iconic HSR orbital electron rings around a dense core
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <ellipse
          cx="12"
          cy="12"
          rx="9.8"
          ry="5.1"
          transform="rotate(-35 12 12)"
          stroke="currentColor"
          strokeWidth="1.85"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="9.8"
          ry="5.1"
          transform="rotate(35 12 12)"
          stroke="currentColor"
          strokeWidth="1.85"
        />
        <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        <circle cx="20.0" cy="6.4" r="1.7" fill="currentColor" />
      </svg>
    );
  }

  if (key.includes("imaginary")) {
    // Iconic HSR geometric gilded leaf / diamond tree-crest
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path d="M12 2.0 L15.0 8.8 L12 15.6 L9.0 8.8 Z" fill="currentColor" />
        <path
          d="M8.6 19.6 C5.2 17.4 3.2 14.2 3.4 10.4 C3.6 8.8 4.2 7.4 5.2 6.4 C5.4 9.2 6.3 11.6 7.8 13.6 C8.7 14.8 9.4 15.8 9.8 16.8 C9.2 17.6 8.8 18.6 8.6 19.6 Z"
          fill="currentColor"
        />
        <path
          d="M15.4 19.6 C18.8 17.4 20.8 14.2 20.6 10.4 C20.4 8.8 19.8 7.4 18.8 6.4 C18.6 9.2 17.7 11.6 16.2 13.6 C15.3 14.8 14.6 15.8 14.2 16.8 C14.8 17.6 15.2 18.6 15.4 19.6 Z"
          fill="currentColor"
        />
        <path d="M12 17.6 L14.2 19.9 L12 22.2 L9.8 19.9 Z" fill="currentColor" />
      </svg>
    );
  }

  return <FallbackElementGlyph className={className} style={style} />;
}

/**
 * Zenless Zone Zero attribute emblems rendered as crisp 24x24 inline SVGs
 * using `currentColor`, with bold street-graphic silhouettes at 12px–16px.
 */
export function ZzzAttributeIcon({
  attribute,
  className,
  style,
}: ZzzAttributeIconProps) {
  const key = normalizeKey(attribute);

  if (key.includes("fire")) {
    // Bold street-graphic angular flame
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12.4 2.0 L16.2 7.4 L18.2 5.8 L20.2 13.4 L16.4 21.8 H7.6 L3.8 13.6 L6.2 6.8 L8.4 9.2 Z M12.0 10.6 L15.2 15.0 L12.0 19.0 L8.8 15.0 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("genesis") || key.includes("flare")) {
    // Blue azure flame with 4-point star core for Sunbringer's Genesis Flare
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M13.2 1.8 C12.4 5.2 15.6 6.8 16.0 10.2 C17.4 9.0 18.4 7.6 18.8 6.4 C20.6 9.0 21.2 12.2 20.2 15.4 C19.0 19.0 15.8 21.8 12.0 22.0 C8.0 21.8 4.6 19.0 3.6 15.2 C2.8 12.2 3.4 9.2 5.2 6.8 C5.6 8.2 6.6 9.4 8.0 10.4 C7.4 7.0 9.6 3.8 13.2 1.8 Z M12.0 11.4 L13.1 14.3 L16.0 15.4 L13.1 16.5 L12.0 19.4 L10.9 16.5 L8.0 15.4 L10.9 14.3 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("lumi") || key.includes("lumen")) {
    // Angelic 4-point prismatic starburst with twin halo arcs for Remielle's Lumiflux
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M12 1.6 L14.4 9.6 L22.4 12 L14.4 14.4 L12 22.4 L9.6 14.4 L1.6 12 L9.6 9.6 Z"
          fill="currentColor"
        />
        <circle
          cx="12"
          cy="12"
          r="8.4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="4 3.5"
          opacity="0.72"
        />
      </svg>
    );
  }

  if (key.includes("honed")) {
    // Forged twin-edged blade slash diamond for Ye Shunguang's Honed Edge
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M19.8 2.4 L14.8 11.4 L18.2 13.0 L13.8 14.6 L4.2 21.6 L9.2 12.6 L5.8 11.0 L10.2 9.4 Z M12 10.2 L13.6 12 L12 13.8 L10.4 12 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("frost")) {
    // Sharp angular 8-point faceted diamond-snowflake for Frost
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 1.8 L14.6 7.2 L19.0 5.0 L16.8 9.4 L22.2 12 L16.8 14.6 L19.0 19.0 L14.6 16.8 L12 22.2 L9.4 16.8 L5.0 19.0 L7.2 14.6 L1.8 12 L7.2 9.4 L5.0 5.0 L9.4 7.2 Z M12 9.1 L14.9 12 L12 14.9 L9.1 12 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("ice")) {
    // Sharp angular street-graphic faceted frost crystal
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 1.8 L16.8 6.6 L15.0 8.4 L17.6 8.4 L22.2 12 L17.6 15.6 L15.0 15.6 L16.8 17.4 L12 22.2 L7.2 17.4 L9.0 15.6 L6.4 15.6 L1.8 12 L6.4 8.4 L9.0 8.4 L7.2 6.6 Z M12 8.8 L15.2 12 L12 15.2 L8.8 12 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("wind")) {
    // Bold street-graphic angular twin-vortex cyclone / gale emblem for ZZZ Wind
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M3.2 8.2 H15.0 C17.6 8.2 19.2 6.7 19.2 4.8 C19.2 3.3 18.0 2.2 16.4 2.2 C15.1 2.2 14.1 2.9 13.7 4.0 L15.7 4.6 C15.9 4.2 16.2 4.0 16.5 4.0 C17.0 4.0 17.3 4.3 17.3 4.8 C17.3 5.6 16.5 6.2 15.0 6.2 H4.4 L3.2 8.2 Z"
          fill="currentColor"
        />
        <path
          d="M2.2 12.8 H18.2 C20.4 12.8 21.8 11.4 21.8 9.6 C21.8 8.0 20.6 6.8 19.0 6.8 C17.9 6.8 17.0 7.4 16.5 8.2 L18.3 9.0 C18.5 8.7 18.8 8.6 19.1 8.6 C19.6 8.6 19.9 9.0 19.9 9.6 C19.9 10.3 19.2 10.8 18.1 10.8 H3.4 L2.2 12.8 Z"
          fill="currentColor"
        />
        <path
          d="M5.4 15.4 H15.8 C18.3 15.4 19.9 16.9 19.9 18.8 C19.9 20.5 18.5 21.8 16.6 21.8 C15.2 21.8 14.0 21.0 13.6 19.8 L15.6 19.1 C15.8 19.6 16.1 19.9 16.6 19.9 C17.3 19.9 17.8 19.4 17.8 18.7 C17.8 17.9 17.0 17.4 15.7 17.4 H6.6 L5.4 15.4 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("electric")) {
    // Chunky ZZZ-style jagged voltage bolt
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M10.2 2.0 H18.6 L13.8 9.4 H19.4 L7.4 22.0 L10.6 13.2 H4.8 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("auric")) {
    // Bold calligraphic void-ring / star-void glyph for Auric Ink
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path
          d="M6.4 7.2 A7.4 7.4 0 0 1 18.8 9.0"
          stroke="currentColor"
          strokeWidth="2.15"
          strokeLinecap="round"
        />
        <path
          d="M17.6 16.8 A7.4 7.4 0 0 1 5.2 15.0"
          stroke="currentColor"
          strokeWidth="2.15"
          strokeLinecap="round"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="10.4"
          ry="3.9"
          transform="rotate(-36 12 12)"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <path
          d="M12 7.2 L13.6 10.4 L16.8 12 L13.6 13.6 L12 16.8 L10.4 13.6 L7.2 12 L10.4 10.4 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("ether")) {
    // Bold intersecting orbital ring / star-void glyph
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <circle
          cx="12"
          cy="12"
          r="7.2"
          stroke="currentColor"
          strokeWidth="2.1"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="10.4"
          ry="4.1"
          transform="rotate(-36 12 12)"
          stroke="currentColor"
          strokeWidth="1.9"
        />
        <path
          d="M12 7.6 L13.4 10.6 L16.4 12 L13.4 13.4 L12 16.4 L10.6 13.4 L7.6 12 L10.6 10.6 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  if (key.includes("physical")) {
    // Sharp clenched fist / impact burst chevron
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={className}
        style={style}
      >
        <path d="M5.4 6.0 L8.6 4.4 V10.6 H5.4 Z" fill="currentColor" />
        <path d="M10.2 3.4 H13.8 V10.6 H10.2 Z" fill="currentColor" />
        <path d="M15.4 4.4 L18.6 6.0 V10.6 H15.4 Z" fill="currentColor" />
        <path
          d="M4.2 12.4 H18.8 L17.2 17.6 L12.0 21.2 L6.8 17.6 L4.2 14.8 Z"
          fill="currentColor"
        />
      </svg>
    );
  }

  return <FallbackElementGlyph className={className} style={style} />;
}
