import { AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, Sequence, staticFile } from "remotion";
import type { ReactNode } from "react";
import { ev, said, sceneOf } from "../data";
import { Count, f, Flash, Glitch, Logo, out, pop, ramp, Rise, Screen, Stamp, Tag, useT } from "../lib";
import { C, F, NIGHT, PAPER } from "../theme";

const FULL = { position: "absolute", width: 1920, height: 1080 } as const;

/** The film page between moments: each pair is [scene second, film second]. Slow parts use the 120 fps take. */
const Film = ({ keys }: { keys: [number, number][] }) => (
  <>
    {keys.slice(0, -1).map(([at, film], i) => {
      const [until, to] = keys[i + 1];
      const slow = to <= 7.001;
      const k = slow ? 4 : 1;
      return (
        <Sequence key={i} from={f(at)} durationInFrames={Math.max(1, f(until) - f(at))} layout="none">
          <OffthreadVideo
            muted
            src={staticFile(`clips/${slow ? "c2_film_slow" : "c2_film"}.mp4`)}
            trimBefore={f(film * k)}
            playbackRate={((to - film) * k) / (until - at)}
            style={FULL}
          />
        </Sequence>
      );
    })}
  </>
);

const Source = ({ children, color = C.muted }: { children: ReactNode; color?: string }) => (
  <div style={{ position: "absolute", left: 56, top: 48, fontFamily: F.sans, fontWeight: 500, fontSize: 24, color }}>{children}</div>
);

// ---------------------------------------------------------------- S01  logo

export const S01 = () => {
  const t = useT();
  const { dur } = sceneOf("S01");
  const zoom = 1.12 + 0.06 * ramp(t, 0, dur) + 0.5 * ramp(t, dur - 0.35, dur + 0.3, Easing.in(Easing.cubic));
  return (
    <AbsoluteFill style={{ background: C.cream }}>
      <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
        <Sequence durationInFrames={f(2.05)} layout="none">
          <OffthreadVideo muted src={staticFile("clips/c1_intro.mp4")} playbackRate={1.15} style={FULL} />
        </Sequence>
        <Sequence from={f(2.05)} layout="none">
          <Img src={staticFile("clips/c1_intro.end.png")} style={FULL} />
        </Sequence>
      </AbsoluteFill>
      <Rise text="Tokenized T-bill savings on Stellar" at={2.1} size={44} font={F.sans} color={C.muted} step={0.05} style={{ position: "absolute", top: 730, width: "100%", textAlign: "center" }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S02  the number

export const S02 = () => {
  const t = useT();
  const { dur } = sceneOf("S02");
  const ninety = said("S02", "more") - 0.15;
  const live = said("S02", "defi") + 0.55;
  const move = ramp(t, ninety - 0.1, ninety + 0.35);
  const meter = ev("c8_usage", "show", "idle").box;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ transform: `scale(${1 + 0.018 * t})` }}>
        <Film keys={[[0, 0], [dur + 0.5, 2.5]]} />
      </AbsoluteFill>
      <Source>Stellar Horizon · Dec 12, 2026</Source>
      <div style={{ position: "absolute", left: 960, top: 420, transform: `translate(-50%, -50%) translate(${-560 * move}px, ${-250 * move}px) scale(${1 - 0.62 * move})`, textAlign: "center" }}>
        <Count at={0.45} d={1.5} to={11.9} format={(v) => `$${v.toFixed(1)}M`} size={330} />
        <div style={{ opacity: ramp(t, 1.3, 1.7) * (1 - ramp(t, ninety - 0.15, ninety + 0.05)), fontFamily: F.sans, fontWeight: 500, fontSize: 54, marginTop: 34, color: C.ink, whiteSpace: "nowrap" }}>of tokenized US Treasuries live on Stellar</div>
      </div>
      {t >= ninety && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 350, textAlign: "center" }}>
          <Count at={ninety + 0.22} d={0.7} to={90} format={(v) => `${Math.round(v)}%+`} size={300} color={C.pinkStrong} />
          <Rise text="outside DeFi" at={ninety + 0.35} size={150} style={{ marginTop: 24 }} />
          {/* ten blocks, nine of them idle */}
          <div style={{ display: "flex", gap: 16, justifyContent: "center", marginTop: 44 }}>
            {Array.from({ length: 10 }, (_, i) => (
              <div
                key={i}
                style={{
                  width: 92,
                  height: 26,
                  boxSizing: "border-box",
                  borderRadius: 4,
                  transform: `scale(${pop(t, ninety + 0.5 + i * 0.07)})`,
                  background: i === 9 ? C.pinkStrong : "rgb(27 22 34 / 0.12)",
                  border: i === 9 ? "none" : "2px solid rgb(27 22 34 / 0.22)",
                }}
              />
            ))}
          </div>
        </div>
      )}
      {t >= live && (
        <AbsoluteFill style={{ transform: `translateX(${(1 - ramp(t, live, live + 0.3, out)) * 100}%)` }}>
          <Screen
            parts={[{ at: 0, still: "c8_usage.meter" }]}
            shots={[
              { at: live, box: meter, s: 1.2, fy: 500 },
              { at: live + 0.5, box: [meter[0], meter[1] + 60, 620, 130], s: 2.1, fx: 820 },
            ]}
          />
          <Stamp at={live + 0.55} x={1440} y={190} size={42} bg={C.ok}>
            live from Stellar mainnet
          </Stamp>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S03  the wall

export const S03 = () => {
  const t = useT();
  const { dur } = sceneOf("S03");
  const at = [said("S03", "seed"), said("S03", "gas"), said("S03", "complex"), said("S03", "markets")];
  const labels = ["Seed phrases", "Gas fees", "Complex wallets", "Thin markets"];
  const spots = [[500, 250, -5], [1440, 290, 4], [430, 690, 4], [1470, 740, -4]];
  const push = Math.max(0, ...at.map((a) => (t < a ? 0 : Math.exp(-(t - a) * 4))));
  const shake = Math.sin(t * 70) * (push * 7 + 3 * ramp(t, at[3] + 0.6, dur));
  return (
    <AbsoluteFill style={{ background: C.cream }}>
      <AbsoluteFill style={{ transform: `translate(${shake}px, ${shake * 0.5}px) scale(${1.17 + 0.03 * t + 0.05 * push})` }}>
        <Film keys={[[0, 2.45], [at[0], 3.55], [at[1], 4.55], [at[2], 5.55], [at[3], 6.5], [dur + 0.5, 6.98]]} />
      </AbsoluteFill>
      <div style={{ opacity: 1 - ramp(t, at[0] - 0.35, at[0] - 0.05) }}>
        <Rise text="Between yield and savers:" at={0.25} size={96} style={{ position: "absolute", top: 90, width: "100%", textAlign: "center" }} />
        <Rise text="a wall" at={said("S03", "wall") - 0.35} size={240} color={C.pinkStrong} style={{ position: "absolute", top: 640, width: "100%", textAlign: "center" }} />
      </div>
      {labels.map((l, i) => {
        const [x, y, rot] = spots[i];
        // every push lifts the labels that are already stuck to the sheet
        const lift = 1 + 0.09 * push;
        return (
          <div
            key={l}
            style={{
              position: "absolute",
              left: 960 + (x - 960) * lift,
              top: 500 + (y - 500) * lift,
              transform: `translate(-50%, -50%) rotate(${rot + shake * 0.3}deg) scale(${pop(t, at[i], 10, 210) * lift})`,
              opacity: t < at[i] ? 0 : 1,
            }}
          >
            <Tag size={66} style={{ boxShadow: "0 14px 50px rgb(27 22 34 / 0.22)" }}>{l}</Tag>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S04  what happened in February

const SPIKE = "M0 300 L60 297 L120 302 L190 298 L260 301 L340 297 L420 300 L470 298 L505 20 L540 14 L590 18 L660 12";

export const S04 = () => {
  const t = useT();
  const trade = said("S04", "trade");
  const lost = said("S04", "lost") - 0.1;
  const line = 0.6 * ramp(t, 1.4, trade + 0.25, Easing.linear) + 0.4 * ramp(t, trade + 0.25, trade + 0.6, out);
  const here = 1 - ramp(t, lost - 0.15, lost + 0.1);
  return (
    <Glitch at={[0.05, trade + 0.3, lost, lost + 1.3]}>
      <AbsoluteFill style={{ background: NIGHT }}>
        <Source color={C.lavender}>Source: BlockSec</Source>
        <div style={{ position: "absolute", left: 130, top: 130, opacity: here }}>
          <Rise text="Feb 22, 2026" at={0.35} size={50} font={F.mono} color={C.butter} />
          <Rise text="YieldBlox pool on Stellar" at={0.75} size={132} color={C.cream} style={{ marginTop: 22, whiteSpace: "nowrap" }} />
        </div>
        {t > 1.2 && (
          <div style={{ position: "absolute", left: 130, top: 420, width: 1660, height: 480, opacity: here }}>
            <svg width="1660" height="480" viewBox="0 0 660 320" preserveAspectRatio="none">
              {[60, 140, 220, 300].map((y) => (
                <line key={y} x1="0" x2="660" y1={y} y2={y} stroke="#fff" strokeOpacity="0.09" vectorEffect="non-scaling-stroke" />
              ))}
              {/* revealed from the left: dashes and a non-scaling stroke do not mix */}
              <clipPath id="spike"><rect x="-5" y="-20" width={670 * (line < 0.6 ? line * 1.2 : 0.72 + (line - 0.6) * 0.75)} height="360" /></clipPath>
              <path clipPath="url(#spike)" d={SPIKE} fill="none" stroke={line > 0.62 ? C.redSoft : C.pink} strokeWidth="8" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <Stamp at={1.7} x={110} y={375} size={42} bg="transparent" color={C.pink}>$1.05</Stamp>
            <Stamp at={trade - 0.15} x={960} y={375} size={46} bg={C.cream} color={C.ink}>one trade</Stamp>
            <Stamp at={trade + 0.45} x={1500} y={110} size={70} bg={C.red}>over $100</Stamp>
            <Stamp at={said("S04", "oracle")} x={620} y={190} size={58} bg={C.butter} color={C.ink} rotate={-3}>oracle fooled</Stamp>
          </div>
        )}
        {t >= lost - 0.1 && (
          <div style={{ position: "absolute", left: 0, right: 0, top: 250, textAlign: "center" }}>
            <Count at={lost} d={1.3} to={10} format={(v) => `−$${v.toFixed(v < 9.95 ? 1 : 0)}M`} size={400} color={C.redSoft} />
            <div style={{ marginTop: 60, transform: `scale(${pop(t, lost + 0.7)})` }}>
              <Tag size={62} bg={C.butter} color={C.ink}>oracle manipulation</Tag>
            </div>
          </div>
        )}
        <Flash at={lost} color={C.red} power={0.8} />
      </AbsoluteFill>
    </Glitch>
  );
};

// ---------------------------------------------------------------- S05  through the wall

export const S05 = () => {
  const t = useT();
  const { dur } = sceneOf("S05");
  const wash = 6.15;
  const title = wash - 0.15;
  const k = interpolate(t, [0.9, 1.1, 1.8], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: C.cream }}>
      <AbsoluteFill style={{ transform: `translate(${Math.sin(t * 80) * k * 9}px, 0) scale(${1 + 0.05 * k})` }}>
        <Film keys={[[0, 6.65], [0.4, 7], [wash, 12]]} />
      </AbsoluteFill>
      {t < title + 0.2 && (
        <>
          <Stamp at={said("S05", "deposit")} until={title - 0.1} x={370} y={230} size={70}>Deposit USDC</Stamp>
          <Stamp at={said("S05", "earn")} until={title - 0.1} x={1500} y={780} size={70} bg={C.butter} color={C.ink}>Earn T-bill returns</Stamp>
        </>
      )}
      {t >= title && (
        <AbsoluteFill style={{ background: PAPER, opacity: ramp(t, title, title + 0.2) }}>
          <div style={{ position: "absolute", left: 150, top: 110, transform: `scale(${pop(t, title + 0.05)})`, transformOrigin: "0 50%" }}>
            <Logo size={76} draw={ramp(t, title + 0.1, title + 0.8)} />
          </div>
          <div style={{ position: "absolute", left: 140, top: 270, transform: `scale(${1 + 0.012 * (t - title)})`, transformOrigin: "0 50%" }}>
            <Rise text="Treasury yield" at={title + 0.2} size={230} style={{ whiteSpace: "nowrap" }} />
            <Rise text="for your dollars." at={title + 0.4} size={230} style={{ whiteSpace: "nowrap" }} />
            <svg width="720" height="34" viewBox="0 0 720 34" style={{ position: "absolute", left: 790, top: 478, overflow: "visible" }}>
              <path d="M6 20C100 8 190 26 290 16S510 6 600 14 690 22 714 10" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - ramp(t, title + 0.9, title + 1.4)} fill="none" stroke={C.pinkStrong} strokeWidth="5" strokeLinecap="round" />
            </svg>
          </div>
          <Stamp at={said("S05", "never") - 0.05} until={dur + 1} x={590} y={850} size={48}>Priced by the issuer, never by a market</Stamp>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
