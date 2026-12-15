import Sparkle from "./Sparkle";

/**
 * RWASplash logo: a small planet (pink to butter gradient) with a thin butter ring tilted -20 degrees,
 * then the word, one span per letter, each letter crossed by a small ring trace (the opening intro draws them).
 * The back half of the ring is drawn before the planet, the front half after it.
 * All sizes are in em of a 22px base, so IntroLogo can render the very same logo larger and fly it into place.
 * Server-safe (no hooks); pass a distinct `id` when two marks share a page.
 */
export function LogoMark({ size = 28, id = "rwas-mark", className }: { size?: number | string; id?: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={className} overflow="visible">
      <defs>
        <linearGradient id={`${id}-planet`} x1="0.15" y1="0.1" x2="0.85" y2="0.95">
          <stop offset="0" stopColor="#FCEEA8" />
          <stop offset="1" stopColor="#F1A6D6" />
        </linearGradient>
      </defs>
      <g transform="rotate(-20 16 16)">
        {/* back half of the ring (upper arc), behind the planet */}
        <path data-part="ring" d="M1.5 16 A14.5 4.6 0 0 1 30.5 16" pathLength={1} fill="none" stroke="var(--gold)" strokeWidth="1.5" strokeLinecap="round" />
      </g>
      <circle data-part="planet" cx="16" cy="16" r="8.6" fill={`url(#${id}-planet)`} />
      <g transform="rotate(-20 16 16)">
        {/* front half (lower arc): a background-colored gap first so it reads as passing in front */}
        <path data-part="ring2" d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" pathLength={1} fill="none" stroke="var(--bg)" strokeWidth="3.4" strokeLinecap="round" />
        <path data-part="ring2" d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" pathLength={1} fill="none" stroke="var(--gold)" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** The word, letter by letter, in the display face. */
export const LOGO_LETTERS = ["R", "W", "A", "S", "p", "l", "a", "s", "h"].map((ch) => ({ ch }));
/** The letter that gets the small ✦ beside it (the "a" of Splash). */
export const SPARKLE_LETTER = 6;

// where each letter's ring trace sits (left and top of the trace box, in % of the letter box), so no two look alike
const TRACE_AT: ReadonlyArray<readonly [number, number]> = [
  [10, 34], [30, 52], [24, 40], [14, 30], [26, 46], [4, 26], [30, 54], [22, 36], [28, 44],
];


/** A small tilted ring arc across a letter: about 40% of its height long, butter and pink in turn. */
export function LetterTrace({ i }: { i: number }) {
  const [x, y] = TRACE_AT[i % TRACE_AT.length];
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 36 14"
      overflow="visible"
      className="pointer-events-none absolute h-[0.14em] w-[0.36em] -rotate-20"
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      <path data-part="trace" d="M3 3 Q18 15 33 3" pathLength={1} fill="none" stroke={i % 2 ? "var(--pink)" : "var(--butter)"} strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/** The letters with their traces (shared by the header logo and the intro, so both lay out the same). */
export function LogoWord({ letterExtra }: { letterExtra?: (i: number) => React.ReactNode }) {
  return (
    <span className="whitespace-nowrap">
      {LOGO_LETTERS.map((l, i) => (
        <span key={i} data-letter={i} className="relative inline-block">
          {letterExtra ? letterExtra(i) : l.ch}
          <LetterTrace i={i} />
          {i === SPARKLE_LETTER && (
            // a zero-size marker right after the glyph sits on its baseline: the ✦ hangs at x-height, to the right
            <span aria-hidden="true" className="relative inline-block h-0 w-0">
              <Sparkle
                part="sparkle"
                size="0.3em"
                color="var(--pink-strong)"
                className="absolute bottom-[calc(1ex+0.2em)] -left-[0.07em] translate-y-1/2"
              />
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

export default function Logo({ id }: { id?: string }) {
  return (
    <span data-logo-target="" className="inline-flex items-center gap-[0.3636em] font-display text-[22px] leading-none text-text">
      <LogoMark size="1.2727em" id={id} />
      <LogoWord />
    </span>
  );
}
