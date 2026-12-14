/**
 * Static Saturn for browsers without WebGL: a planet and ring drawn with CSS gradients, under a
 * blurred, semi-transparent veil that clears over the planet (the same idea as the membrane).
 * No script, no images. Same position as the scene: 68% / 50% on wide screens, on top on phones.
 */
const PLANET =
  "radial-gradient(circle at 70% 26%, rgb(255 255 255 / 0.35) 0%, transparent 32%, transparent 48%, rgb(58 40 78 / 0.55) 100%)," +
  "linear-gradient(158deg, #d5d0f1 0%, #fceea8 16%, #f7cfdb 28%, #fceea8 40%, #f1a6d6 52%, #fceea8 63%, #f7cfdb 76%, #d5d0f1 100%)";
const RING =
  "radial-gradient(ellipse closest-side, transparent 58%, rgb(252 238 168 / 0.75) 60%, rgb(247 207 219 / 0.6) 74%, transparent 75%, transparent 77%, rgb(241 166 214 / 0.7) 79%, rgb(241 166 214 / 0.5) 97%, transparent 99%)";

export default function SaturnFallback() {
  return (
    <div
      aria-hidden="true"
      data-saturn-fallback=""
      className="pointer-events-none absolute inset-0 overflow-hidden [--fx:50%] [--fy:30%] wide:[--fx:68%] wide:[--fy:50%]"
    >
      <div className="absolute left-[var(--fx)] top-[var(--fy)] aspect-square w-[min(36vw,17svh)] -translate-x-1/2 -translate-y-1/2 wide:w-[min(23vw,40svh)]">
        {/* ring, back half (behind the planet) */}
        <div
          className="absolute left-1/2 top-1/2 h-[60%] w-[230%] -translate-x-1/2 -translate-y-1/2 rotate-[-22deg] [clip-path:inset(0_0_50%_0)]"
          style={{ backgroundImage: RING }}
        />
        <div className="absolute inset-0 rounded-full shadow-[0_0_60px_rgb(241_166_214/0.45)]" style={{ backgroundImage: PLANET }} />
        {/* ring, front half */}
        <div
          className="absolute left-1/2 top-1/2 h-[60%] w-[230%] -translate-x-1/2 -translate-y-1/2 rotate-[-22deg] [clip-path:inset(50%_0_0_0)]"
          style={{ backgroundImage: RING }}
        />
      </div>
      {/* the membrane: blurred and milky, clearer where the planet presses against it */}
      <div className="absolute inset-0 bg-[rgb(var(--veil)/0.4)] backdrop-blur-[6px] [mask-image:radial-gradient(circle_at_var(--fx)_var(--fy),transparent_0,transparent_7vmin,black_24vmin)]" />
    </div>
  );
}
