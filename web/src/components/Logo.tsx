/**
 * RWASplash logo: a small planet (pink to butter gradient) with a thin butter ring tilted -20 degrees.
 * The back half of the ring is drawn before the planet, the front half after it.
 * Server-safe (no hooks); pass a distinct `id` when two marks share a page.
 */
export function LogoMark({ size = 28, id = "rwas-mark", className }: { size?: number; id?: string; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={className}>
      <defs>
        <linearGradient id={`${id}-planet`} x1="0.15" y1="0.1" x2="0.85" y2="0.95">
          <stop offset="0" stopColor="#FCEEA8" />
          <stop offset="1" stopColor="#F1A6D6" />
        </linearGradient>
      </defs>
      <g transform="rotate(-20 16 16)">
        {/* back half of the ring (upper arc), behind the planet */}
        <path d="M1.5 16 A14.5 4.6 0 0 1 30.5 16" fill="none" stroke="var(--gold)" strokeWidth="1.5" strokeLinecap="round" />
      </g>
      <circle cx="16" cy="16" r="8.6" fill={`url(#${id}-planet)`} />
      <g transform="rotate(-20 16 16)">
        {/* front half (lower arc): an ink gap first so it reads as passing in front */}
        <path d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" fill="none" stroke="var(--bg)" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" fill="none" stroke="var(--gold)" strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export default function Logo({ size = 28, id }: { size?: number; id?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-text">
      <LogoMark size={size} id={id} />
      <span className="text-lg leading-none">
        <span className="font-sans font-semibold tracking-tight">RWA</span>
        <span className="font-serif text-[1.3rem] italic">Splash</span>
      </span>
    </span>
  );
}
