import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame } from "remotion";
import { type Box, FPS } from "./data";
import { C, F } from "./theme";

export const f = (s: number) => Math.round(s * FPS);
/** Seconds since the start of the enclosing sequence. */
export const useT = () => useCurrentFrame() / FPS;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ramp = (t: number, a: number, b: number, ease: (x: number) => number = Easing.inOut(Easing.cubic)) =>
  interpolate(t, [a, Math.max(b, a + 0.001)], [0, 1], { ...clamp, easing: ease });
export const out = Easing.out(Easing.cubic);
export const pop = (t: number, at: number, damping = 13, stiffness = 170) =>
  t < at ? 0 : spring({ frame: (t - at) * FPS, fps: FPS, config: { damping, stiffness, mass: 0.7 } });

// ---------------------------------------------------------------- a recorded screen with a camera

export type Part =
  | { at: number; clip: string; from: number; to: number; until: number; tag?: boolean } // plays from..to of the clip in at..until
  | { at: number; still: string };
export type Shot = { at: number; box?: Box; s: number; d?: number; fx?: number; fy?: number };

const camera = (t: number, shots: Shot[]) => {
  const place = (k: Shot) => {
    const [x, y, w, h] = k.box ?? [0, 0, 1920, 1080];
    return { cx: x + w / 2, cy: y + h / 2, s: k.s, fx: k.fx ?? 960, fy: k.fy ?? (k.box ? 470 : 540) };
  };
  let cur = place(shots[0]);
  let since = shots[0].at;
  for (const k of shots.slice(1)) {
    if (t < k.at) break;
    const to = place(k);
    const p = ramp(t, k.at, k.at + (k.d ?? 0.25), Easing.inOut(Easing.cubic));
    // the drift of the shot before is carried into the move, so nothing jumps
    const drift = 1 + 0.014 * (k.at - since);
    const mix = (a: number, b: number) => a + (b - a) * p;
    cur = { cx: mix(cur.cx, to.cx), cy: mix(cur.cy, to.cy), s: mix(cur.s * drift, to.s), fx: mix(cur.fx, to.fx), fy: mix(cur.fy, to.fy) };
    since = k.at + (k.d ?? 0.25) * p;
  }
  const s = cur.s * (1 + 0.014 * Math.max(0, t - since)); // the slow push in
  const x = Math.min(0, Math.max(1920 - 1920 * s, cur.fx - cur.cx * s));
  const y = Math.min(0, Math.max(1080 - 1080 * s, cur.fy - cur.cy * s));
  return { s, x, y };
};

export const Screen = ({ parts, shots, children, blur = 0 }: { parts: Part[]; shots: Shot[]; children?: (s: number) => ReactNode; blur?: number }) => {
  const t = useT();
  const cam = camera(t, shots);
  const tagged = parts.find((p) => "tag" in p && p.tag && t >= p.at && t < p.until);
  return (
    <AbsoluteFill style={{ background: C.cream, overflow: "hidden" }}>
      <div style={{ position: "absolute", width: 1920, height: 1080, transformOrigin: "0 0", transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`, filter: blur > 0.1 ? `blur(${blur}px)` : undefined }}>
        {parts.map((p, i) => {
          const end = parts[i + 1]?.at;
          const dur = end === undefined ? undefined : Math.max(1, f(end) - f(p.at));
          return (
            <Sequence key={i} from={f(p.at)} durationInFrames={dur} layout="none">
              {"still" in p ? (
                <Img src={staticFile(`clips/${p.still}.png`)} style={{ position: "absolute", width: 1920, height: 1080 }} />
              ) : (
                <OffthreadVideo muted src={staticFile(`clips/${p.clip}.mp4`)} trimBefore={Math.max(0, f(p.from))} playbackRate={Math.max(0.1, (p.to - p.from) / (p.until - p.at))} style={{ position: "absolute", width: 1920, height: 1080 }} />
              )}
            </Sequence>
          );
        })}
        {children?.(cam.s)}
      </div>
      {tagged && <SpedUp />}
    </AbsoluteFill>
  );
};

const SpedUp = () => (
  <div style={{ position: "absolute", top: 36, right: 40, display: "flex", alignItems: "center", gap: 12, padding: "10px 20px", background: C.ink, color: C.cream, fontFamily: F.sans, fontWeight: 500, fontSize: 24, borderRadius: 999 }}>
    <svg width="26" height="18" viewBox="0 0 26 18"><path d="M1 1 L12 9 L1 17 Z M13 1 L24 9 L13 17 Z" fill={C.butter} /></svg>
    sped up
  </div>
);

/** A thin pink frame drawn around an element of the recorded page, with a short label. */
export const Callout = ({ box, at, until, label, s, side = "top", pad = 10, dx = 0 }: { box: Box; at: number; until?: number; label?: string; s: number; side?: "top" | "bottom" | "left" | "right"; pad?: number; dx?: number }) => {
  const t = useT();
  if (t < at || (until !== undefined && t > until)) return null;
  const draw = ramp(t, at, at + 0.35, out);
  const lab = pop(t, at + 0.12);
  const [x, y, w, h] = [box[0] - pad / s * 1.4, box[1] - pad / s, box[2] + (pad / s) * 2.8, box[3] + (pad / s) * 2];
  const k = 1 / s;
  const pos: CSSProperties =
    side === "top" ? { left: x + w / 2 + dx, top: y - 14 * k, transform: `translate(-50%, -100%) scale(${k * lab})`, transformOrigin: "50% 100%" }
    : side === "bottom" ? { left: x + w / 2 + dx, top: y + h + 14 * k, transform: `translate(-50%, 0) scale(${k * lab})`, transformOrigin: "50% 0" }
    : side === "left" ? { left: x - 16 * k, top: y + h / 2, transform: `translate(-100%, -50%) scale(${k * lab})`, transformOrigin: "100% 50%" }
    : { left: x + w + 16 * k, top: y + h / 2, transform: `translate(0, -50%) scale(${k * lab})`, transformOrigin: "0 50%" };
  return (
    <>
      <svg style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, overflow: "visible" }}>
        <rect x={x} y={y} width={w} height={h} rx={10 * k} fill={C.pink} fillOpacity={0.1 * draw} stroke={C.pink} strokeWidth={4 * k} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - draw} />
      </svg>
      {label && (
        <div style={{ position: "absolute", ...pos }}>
          <Tag>{label}</Tag>
        </div>
      )}
    </>
  );
};

export const Tag = ({ children, size = 34, bg = C.ink, color = C.cream, style }: { children: ReactNode; size?: number; bg?: string; color?: string; style?: CSSProperties }) => (
  <div style={{ display: "inline-block", whiteSpace: "nowrap", background: bg, color, fontFamily: F.sans, fontWeight: 500, fontSize: size, lineHeight: 1.1, padding: `${size * 0.32}px ${size * 0.62}px`, borderRadius: 6, ...style }}>{children}</div>
);

/** A big label that pops in over the picture. */
export const Stamp = ({ at, until = 1e9, x, y, children, size = 44, bg = C.ink, color = C.cream, rotate = 0 }: { at: number; until?: number; x: number; y: number; children: ReactNode; size?: number; bg?: string; color?: string; rotate?: number }) => {
  const t = useT();
  if (t < at || t > until + 0.2) return null;
  const p = pop(t, at) * (1 - ramp(t, until, until + 0.18));
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `translate(-50%, -50%) rotate(${rotate}deg) scale(${p})` }}>
      <Tag size={size} bg={bg} color={color} style={{ boxShadow: "0 10px 40px rgb(27 22 34 / 0.18)" }}>{children}</Tag>
    </div>
  );
};

/** Words that rise one after the other out of their own line. */
export const Rise = ({ text, at, size, font = F.display, color = C.ink, step = 0.07, style }: { text: string; at: number; size: number; font?: string; color?: string; step?: number; style?: CSSProperties }) => {
  const t = useT();
  return (
    <div style={{ fontFamily: font, fontSize: size, lineHeight: 1.08, color, letterSpacing: font === F.display ? "-0.01em" : undefined, fontWeight: font === F.sans ? 500 : 400, ...style }}>
      {text.split(" ").map((w, i) => (
        <span key={i} style={{ display: "inline-block", overflow: "hidden", verticalAlign: "top", paddingBottom: "0.18em", marginBottom: "-0.18em", marginRight: "0.24em" }}>
          <span style={{ display: "inline-block", transform: `translateY(${(1 - ramp(t, at + i * step, at + i * step + 0.45, out)) * 120}%)` }}>{w}</span>
        </span>
      ))}
    </div>
  );
};

/** A number that counts to its value. */
export const Count = ({ at, d = 0.9, from = 0, to, format, size, color = C.ink, style }: { at: number; d?: number; from?: number; to: number; format: (v: number) => string; size: number; color?: string; style?: CSSProperties }) => {
  const t = useT();
  const v = from + (to - from) * ramp(t, at, at + d, Easing.out(Easing.exp));
  const p = pop(t, at, 14, 140);
  const land = t > at + d * 0.8 ? Math.exp(-(t - at - d * 0.8) * 9) * 0.05 : 0;
  return <div style={{ fontFamily: F.mono, fontWeight: 500, fontSize: size, lineHeight: 1, letterSpacing: "-0.04em", color, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", opacity: Math.min(1, p * 2), transform: `scale(${0.7 + 0.3 * p + land})`, ...style }}>{format(v)}</div>;
};

export const Sparkle = ({ size, color = C.pinkStrong, style }: { size: number | string; color?: string; style?: CSSProperties }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} style={style}><path d="M12 0C12.55 7.3 16.7 11.45 24 12 16.7 12.55 12.55 16.7 12 24 11.45 16.7 7.3 12.55 0 12 7.3 11.45 11.45 7.3 12 0Z" fill={color} /></svg>
);

/** The site's planet mark and word. */
export const Logo = ({ size, color = C.ink, bg = C.cream, draw = 1 }: { size: number; color?: string; bg?: string; draw?: number }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: size * 0.36, fontFamily: F.display, fontSize: size, lineHeight: 1, color }}>
    <svg width={size * 1.27} height={size * 1.27} viewBox="0 0 32 32" overflow="visible">
      <defs><linearGradient id="planet" x1="0.15" y1="0.1" x2="0.85" y2="0.95"><stop offset="0" stopColor={C.butter} /><stop offset="1" stopColor={C.pink} /></linearGradient></defs>
      <path transform="rotate(-20 16 16)" d="M1.5 16 A14.5 4.6 0 0 1 30.5 16" pathLength={1} strokeDasharray="1 2" strokeDashoffset={1 - draw} fill="none" stroke={C.gold} strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="16" cy="16" r={8.6 * Math.min(1, draw * 1.4)} fill="url(#planet)" />
      <g transform="rotate(-20 16 16)">
        <path d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" pathLength={1} strokeDasharray="1 2" strokeDashoffset={1 - draw} fill="none" stroke={bg} strokeWidth="3.4" />
        <path d="M30.5 16 A14.5 4.6 0 0 1 1.5 16" pathLength={1} strokeDasharray="1 2" strokeDashoffset={1 - draw} fill="none" stroke={C.gold} strokeWidth="1.5" strokeLinecap="round" />
      </g>
    </svg>
    <span style={{ position: "relative" }}>RWASplash<Sparkle size={size * 0.28} style={{ position: "absolute", right: size * 0.46, top: -size * 0.04, transform: `scale(${draw})` }} /></span>
  </div>
);

// ---------------------------------------------------------------- transitions and distortion

/** Short colour-split and slice glitch over its children, for `d` seconds from each time in `at`. */
export const Glitch = ({ at, d = 0.35, children }: { at: number[]; d?: number; children: ReactNode }) => {
  const t = useT();
  const hit = at.find((a) => t >= a && t < a + d);
  if (hit === undefined) return <>{children}</>;
  const n = Math.floor((t - hit) * FPS);
  const power = 1 - (t - hit) / d;
  const r = (k: number) => { const v = Math.sin((n + 1) * 91.7 + k * 47.3) * 43758.5; return v - Math.floor(v); };
  return (
    <>
      {children}
      {[0, 1, 2, 3].map((i) => {
        const top = r(i) * 90;
        const h = 4 + r(i + 9) * 16;
        return (
          <AbsoluteFill key={i} style={{ clipPath: `inset(${top}% 0 ${Math.max(0, 100 - top - h)}% 0)`, transform: `translateX(${(r(i + 4) - 0.5) * 220 * power}px)`, filter: i % 2 ? "hue-rotate(60deg) saturate(2.2)" : "contrast(1.3)" }}>
            {children}
          </AbsoluteFill>
        );
      })}
      <AbsoluteFill style={{ background: n % 2 ? "#FF2A3C" : "#34E5FF", mixBlendMode: "screen", opacity: 0.16 * power }} />
    </>
  );
};

export const Flash = ({ at, color = "#fff", d = 0.35, power = 1 }: { at: number; color?: string; d?: number; power?: number }) => {
  const t = useT();
  if (t < at || t > at + d) return null;
  return <AbsoluteFill style={{ background: color, opacity: power * (1 - ramp(t, at, at + d, out)) }} />;
};
