/** Static Saturn in the same palette, for browsers without WebGL. Pure SVG, no script. */
export default function SaturnFallback() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg
        viewBox="0 0 400 400"
        className="absolute left-1/2 top-[30%] w-[96vw] max-h-[44svh] -translate-x-1/2 -translate-y-1/2 wide:left-[68%] wide:top-1/2 wide:max-h-[90svh] wide:w-[62vw]"
      >
        <defs>
          <radialGradient id="sf-haze" cx="0.5" cy="0.55" r="0.5">
            <stop offset="0" stopColor="#F1A6D6" stopOpacity="0.38" />
            <stop offset="0.45" stopColor="#F59A7A" stopOpacity="0.16" />
            <stop offset="0.8" stopColor="#B9B4E6" stopOpacity="0.07" />
            <stop offset="1" stopColor="#0E0B14" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="sf-bands" x1="0" y1="0" x2="0" y2="1" gradientTransform="rotate(22 0.5 0.5)">
            <stop offset="0" stopColor="#D5D0F1" />
            <stop offset="0.18" stopColor="#FCEEA8" />
            <stop offset="0.3" stopColor="#F7CFDB" />
            <stop offset="0.42" stopColor="#FCEEA8" />
            <stop offset="0.55" stopColor="#F1A6D6" />
            <stop offset="0.66" stopColor="#FCEEA8" />
            <stop offset="0.8" stopColor="#F7CFDB" />
            <stop offset="1" stopColor="#D5D0F1" />
          </linearGradient>
          <radialGradient id="sf-shade" cx="0.72" cy="0.28" r="0.95">
            <stop offset="0.35" stopColor="#0E0B14" stopOpacity="0" />
            <stop offset="0.85" stopColor="#0E0B14" stopOpacity="0.88" />
          </radialGradient>
          <linearGradient id="sf-ring" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#F1A6D6" />
            <stop offset="0.5" stopColor="#FCEEA8" />
            <stop offset="1" stopColor="#F1A6D6" />
          </linearGradient>
        </defs>
        <circle cx="200" cy="205" r="200" fill="url(#sf-haze)" />
        <g transform="rotate(-22 200 200)" fill="none" stroke="url(#sf-ring)">
          <path d="M18 200 A182 48 0 0 1 382 200" strokeWidth="14" strokeOpacity="0.55" />
          <path d="M40 200 A160 42 0 0 1 360 200" strokeWidth="6" strokeOpacity="0.35" />
        </g>
        <circle cx="200" cy="200" r="86" fill="url(#sf-bands)" />
        <circle cx="200" cy="200" r="86" fill="url(#sf-shade)" />
        <circle cx="200" cy="200" r="86" fill="none" stroke="#F1A6D6" strokeOpacity="0.35" strokeWidth="1.5" />
        <g transform="rotate(-22 200 200)" fill="none" stroke="url(#sf-ring)">
          <path d="M382 200 A182 48 0 0 1 18 200" strokeWidth="14" strokeOpacity="0.7" />
          <path d="M360 200 A160 42 0 0 1 40 200" strokeWidth="6" strokeOpacity="0.45" />
        </g>
      </svg>
    </div>
  );
}
