/**
 * A thin four-pointed star (✦), the site's one ornament. It twinkles very slowly (opacity 0.7 to 1 over 4 s),
 * and stays still with reduced motion. Server-safe.
 */
export default function Sparkle({
  size = "0.2em",
  color = "currentColor",
  className = "",
  still = false,
  part,
}: {
  size?: number | string;
  color?: string;
  className?: string;
  still?: boolean;
  part?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      overflow="visible"
      data-part={part}
      className={`${still ? "" : "sparkle-twinkle"} ${className}`}
    >
      <path d="M12 0C12.55 7.3 16.7 11.45 24 12 16.7 12.55 12.55 16.7 12 24 11.45 16.7 7.3 12.55 0 12 7.3 11.45 11.45 7.3 12 0Z" fill={color} />
    </svg>
  );
}

/**
 * A letter with an ornament pinned to it, whatever the font: the letter and a zero-size marker share one
 * grid cell and are aligned on their baselines, so the marker sits exactly on the letter's baseline,
 * centered on the glyph. Children are positioned from there (bottom: 0 is the baseline; use ex for x-height).
 */
export function OnLetter({ letter, children }: { letter: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-grid">
      <span className="self-baseline [grid-area:1/1]">{letter}</span>
      <span aria-hidden="true" className="relative h-0 w-0 self-baseline justify-self-center [grid-area:1/1]">
        {children}
      </span>
    </span>
  );
}
