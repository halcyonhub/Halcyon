import { forwardRef, type SVGProps } from "react";

export interface BroomIconProps
  extends Omit<SVGProps<SVGSVGElement>, "strokeWidth" | "color"> {
  size?: number | string;
  strokeWidth?: number | string;
  color?: string;
}

/**
 * Crisp angled broom icon matching Halcyon's stroke icon weight at 14px–24px.
 * Used for Process cleanup in Settings and the sidebar footer cleanup control.
 */
export const BroomIcon = forwardRef<SVGSVGElement, BroomIconProps>(
  (
    {
      size = 24,
      strokeWidth = 1.75,
      color = "currentColor",
      className,
      ...rest
    },
    ref
  ) => (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={rest["aria-label"] ? undefined : true}
      {...rest}
    >
      {/* Angled handle */}
      <path d="M19.5 3.5 13.2 10.85" />
      {/* Binding collar */}
      <path d="M10.3 8.7 16.1 13" />
      {/* Flared sweeping bristles */}
      <path d="M10.9 9.2C8.8 11.4 6.4 13.7 4.5 15.8c2.6 2.1 5.7 3.8 9 4.7 1.3-2.5 2.1-5.1 2.2-7.8" />
      {/* Bristle separation strokes */}
      <path d="M7.2 17.7 9.4 14.9" />
      <path d="M10.3 19.4 12.2 16.3" />
    </svg>
  )
);

BroomIcon.displayName = "BroomIcon";

export default BroomIcon;
