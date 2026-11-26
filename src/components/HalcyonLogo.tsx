import { useId } from "react";

interface HalcyonLogoProps {
  size?: number;
  className?: string;
}

export function HalcyonLogo({ size = 18, className }: HalcyonLogoProps) {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const borderId = `${uid}-border`;
  const compact = size <= 20;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="16" y1="1" x2="16" y2="31" gradientUnits="userSpaceOnUse">
          <stop stopColor="#16161e" />
          <stop offset="1" stopColor="#09090d" />
        </linearGradient>
        <linearGradient id={borderId} x1="16" y1="1" x2="16" y2="31" gradientUnits="userSpaceOnUse">
          <stop stopColor="#363647" />
          <stop offset="1" stopColor="#1c1c25" />
        </linearGradient>
      </defs>
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="7.5"
        fill={`url(#${bgId})`}
        stroke={`url(#${borderId})`}
        strokeWidth={compact ? "1.5" : "1"}
      />
      <circle
        cx="16"
        cy="16"
        r="9.2"
        stroke="#f4f4f6"
        strokeOpacity={compact ? "0.28" : "0.22"}
        strokeWidth={compact ? "1.45" : "1.2"}
      />
      <path
        d="M16 6.2C16.55 12.1 19.9 15.45 25.8 16C19.9 16.55 16.55 19.9 16 25.8C15.45 19.9 12.1 16.55 6.2 16C12.1 15.45 15.45 12.1 16 6.2Z"
        fill="#f4f4f6"
      />
    </svg>
  );
}
