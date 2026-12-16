import { AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import type { ComponentType } from "react";
import { DATA, FPS } from "./data";
import { f, out, ramp } from "./lib";
import { SFX } from "./sfx";
import { C, F, useFonts } from "./theme";
import { S01, S02, S03, S04, S05 } from "./scenes/story";
import { S06, S07, S08, S09 } from "./scenes/product";
import { S10 } from "./scenes/attack";
import { S11, S12, S13, S14 } from "./scenes/closing";

/** How a scene comes in over the one before it. */
type Enter = "cut" | "whip" | "whip-up" | "membrane" | "glitch";
const SCENES: Record<string, { C: ComponentType; enter: Enter }> = {
  S01: { C: S01, enter: "cut" },
  S02: { C: S02, enter: "membrane" },
  S03: { C: S03, enter: "cut" }, // the same film goes on
  S04: { C: S04, enter: "glitch" },
  S05: { C: S05, enter: "membrane" },
  S06: { C: S06, enter: "membrane" },
  S07: { C: S07, enter: "whip" },
  S08: { C: S08, enter: "whip" },
  S09: { C: S09, enter: "whip" },
  S10: { C: S10, enter: "cut" },
  S11: { C: S11, enter: "membrane" },
  S12: { C: S12, enter: "whip-up" },
  S13: { C: S13, enter: "whip" },
  S14: { C: S14, enter: "membrane" },
};
const ENTER = 10; // frames

const In = ({ enter, id, children }: { enter: Enter; id: string; children: React.ReactNode }) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, 0, ENTER, out);
  if (frame > ENTER || enter === "cut") return <AbsoluteFill>{children}</AbsoluteFill>;
  if (enter === "glitch") {
    const on = frame > 5 || [1, 2, 4].includes(frame);
    return <AbsoluteFill style={{ opacity: on ? 1 : 0, transform: frame < 6 ? `translateX(${(frame % 2 ? 60 : -60) * (1 - p)}px)` : undefined }}>{children}</AbsoluteFill>;
  }
  if (enter === "whip" || enter === "whip-up") {
    const up = enter === "whip-up";
    const b = (1 - p) * 46;
    return (
      <AbsoluteFill style={{ transform: up ? `translateY(${(1 - p) * 100}%)` : `translateX(${(1 - p) * 100}%)`, filter: b > 0.5 ? `url(#whip-${id})` : undefined }}>
        <svg style={{ position: "absolute", width: 0, height: 0 }}><filter id={`whip-${id}`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation={up ? `0 ${b}` : `${b} 0`} /></filter></svg>
        {children}
      </AbsoluteFill>
    );
  }
  // membrane: the new scene opens through a stretched hole with a soft, wavy edge
  const r = p * 1250;
  return (
    <AbsoluteFill>
      <svg style={{ position: "absolute", width: 0, height: 0 }}>
        <filter id={`sheet-${id}`} x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.011" numOctaves="3" seed={7} /><feDisplacementMap in="SourceGraphic" scale="190" /><feGaussianBlur stdDeviation="7" /></filter>
        <mask id={`mask-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><ellipse cx="960" cy="540" rx={r * 1.12} ry={r * 0.74} fill="#fff" filter={`url(#sheet-${id})`} /></mask>
      </svg>
      <AbsoluteFill style={{ mask: `url(#mask-${id})`, transform: `scale(${1.12 - 0.12 * p})` }}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

const Captions = () => {
  const t = useCurrentFrame() / FPS;
  const c = DATA.captions.find((x) => t >= x.s && t < x.e);
  if (!c) return null;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 14, display: "flex", justifyContent: "center" }}>
        <div style={{ background: "rgb(27 22 34 / 0.55)", backdropFilter: "blur(14px)", color: "#fff", fontFamily: F.sans, fontWeight: 500, fontSize: 40, lineHeight: 1.13, textAlign: "center", padding: "8px 26px 10px", borderRadius: 8 }}>
          {c.lines.map((l) => <div key={l}>{l}</div>)}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const speech = DATA.scenes.flatMap((s) => s.voice.map((v) => [s.start + v.at, s.start + v.at + v.len] as const));
const db = (v: number) => 10 ** (v / 20);
/** Music at -20 dB, 9 dB lower while somebody speaks. */
const musicVolume = (frame: number) => {
  const t = frame / FPS;
  const near = Math.min(...speech.map(([a, b]) => (t < a ? a - t : t > b ? t - b : 0)));
  return db(interpolate(near, [0, 0.5], [-29, -20], { extrapolateRight: "clamp" })) * interpolate(t, [0, 1, DATA.duration - 2, DATA.duration], [0, 1, 1, 0]);
};

export const Video = () => {
  useFonts();
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {DATA.scenes.map((s, i) => {
        const { C: View, enter } = SCENES[s.id];
        const last = i === DATA.scenes.length - 1;
        return (
          // each scene stays a little longer underneath while the next one comes in
          <Sequence key={s.id} name={s.id} from={f(s.start)} durationInFrames={f(s.dur) + (last ? 0 : ENTER + 1)} premountFor={30}>
            <In enter={enter} id={s.id}><View /></In>
          </Sequence>
        );
      })}
      <Captions />
      {DATA.scenes.flatMap((s) =>
        s.voice.map((v, i) => (
          <Sequence key={`${s.id}-${i}`} name={`voice ${s.id}`} from={f(s.start + v.at)} durationInFrames={f(v.len)} layout="none">
            <Audio src={staticFile(v.src)} trimBefore={f(v.from)} />
          </Sequence>
        )),
      )}
      {SFX.map((x, i) => (
        <Sequence key={i} name={x.name} from={Math.max(0, f(x.at))} durationInFrames={40} layout="none">
          <Audio src={staticFile(`sfx/${x.name}.wav`)} volume={db(-14 + (x.gain ?? 0))} />
        </Sequence>
      ))}
      {DATA.music && <Audio src={staticFile("music.mp3")} volume={musicVolume} loop />}
    </AbsoluteFill>
  );
};
