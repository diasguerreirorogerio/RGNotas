/**
 * RGNotas brand, following the RGConnect family: a type-only wordmark ("RG" in the text color,
 * the product name in the brand blue) and, where only a square fits, an "RG" monogram.
 */

/** RGConnect brand blue: #4c8dff on dark backgrounds, #1f6feb on light ones. */
export const BRAND_BLUE = "#4c8dff";
export const BRAND_BLUE_ON_LIGHT = "#1f6feb";

interface RGNotasLogoProps {
  size?: number;
  /** "green" is kept as the name of the default (brand-colored) variant for existing callers. */
  variant?: "green" | "white" | "black";
  className?: string;
}

/** Square "RG" monogram, for spots where only an icon fits. */
export function RGNotasLogo({ size = 16, variant = "green", className }: RGNotasLogoProps) {
  const colors = {
    green: { bg: BRAND_BLUE, fg: "#ffffff" },
    white: { bg: "#ededec", fg: "#0a0a0a" },
    black: { bg: "#0a0a0a", fg: "#ededec" },
  }[variant];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="RGNotas"
    >
      <rect width="64" height="64" rx="14" fill={colors.bg} />
      <text
        x="32"
        y="43"
        textAnchor="middle"
        fontFamily='system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
        fontSize="30"
        fontWeight="700"
        letterSpacing="-0.5"
        fill={colors.fg}
      >
        RG
      </text>
    </svg>
  );
}

/** Type-only wordmark: "RG" in the current text color and "Notas" in the brand blue. */
export function RGNotasWordmark({ size = 16, variant = "green", className }: RGNotasLogoProps) {
  const accent = variant === "black" ? BRAND_BLUE_ON_LIGHT : BRAND_BLUE;
  return (
    <span
      className={`inline-flex items-center font-bold tracking-[0.01em] ${className ?? ""}`}
      style={{ fontSize: size * 1.12, lineHeight: 1 }}
    >
      RG<span style={{ color: accent }}>Notas</span>
    </span>
  );
}
