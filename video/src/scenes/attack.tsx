import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { type Box, DATA, ev, said, sceneOf } from "../data";
import { Callout, Flash, Glitch, out, pop, ramp, Rise, Screen, Stamp, useT } from "../lib";
import { C, F } from "../theme";
import { grow } from "./product";

// ---------------------------------------------------------------- S10  the attack

/** One of the three guards: a full-screen card with a small chart. */
const Guard = ({ at, until, bg, title, sub, children }: { at: number; until: number; bg: string; title: string; sub: string; children: (t: number) => ReactNode }) => {
  const t = useT();
  if (t < at || t > until + 0.4) return null;
  return (
    <AbsoluteFill style={{ background: bg, transform: `translateY(${(1 - ramp(t, at, at + 0.28, out)) * 100}%)` }}>
      <Rise text={title} at={at + 0.15} size={170} style={{ position: "absolute", left: 130, top: 90, whiteSpace: "nowrap" }} />
      <Rise text={sub} at={at + 0.4} size={50} font={F.sans} step={0.03} style={{ position: "absolute", left: 140, top: 300 }} />
      <svg viewBox="0 0 1660 480" style={{ position: "absolute", left: 130, top: 420, width: 1660, height: 480, overflow: "visible" }}>{children(t - at)}</svg>
    </AbsoluteFill>
  );
};
const draw = (p: number) => ({ pathLength: 1, strokeDasharray: "1 1", strokeDashoffset: 1 - p, opacity: p > 0 ? 1 : 0, fill: "none", strokeWidth: 12, strokeLinejoin: "round", strokeLinecap: "round" }) as const;
const text = { fontFamily: F.mono, fontWeight: 500, fontSize: 44 } as const;
const row = { fontFamily: F.sans, fontWeight: 500, fontSize: 52 } as const;

export const S10 = () => {
  const t = useT();
  const id = "c7_attack";
  const click = ev(id, "click", "Attack");
  const shown = ev(id, "result_shown");
  const red = ev(id, "show", "red box").box;
  const call = ev("c7b_explorer", "show", "rejected call").box;
  const { kept, proposed } = DATA.clips[id].values as { kept: number; proposed: number };
  const hit = 1.65;
  const post = hit + 0.35;
  const plus = said("S10", "plus");
  const no = said("S10", "rejects") - 0.1;
  const safe = said("S10", "and"); // "... and your savings don't move"
  const proof = said("S10", "here") - 0.35;
  const cards = [said("S10", "every") - 0.3, said("S10", "price", 1) - 0.4, said("S10", "big") - 0.35];
  const end = sceneOf("S10").dur;
  const climb = ramp(t, said("S10", "fake") - 0.1, plus + 0.2);
  const explorer = ramp(t, proof, proof + 0.33, out);
  const unchanged: Box = [red[0] + 12, red[1] + 98, red[2] - 24, 74];
  return (
    <AbsoluteFill style={{ background: C.ink }}>
      {t < proof + 0.4 && (
        <Glitch at={[hit, plus, no]} d={0.4}>
          <AbsoluteFill style={{ transform: `translateX(${-explorer * 100}%)` }}>
            <Screen
              parts={[
                { at: 0, clip: id, from: click.t - 1.5, to: click.t + 0.2, until: 1.7 },
                { at: 1.7, clip: id, from: click.t + 0.2, to: shown.t - 0.02, until: no },
                { at: no, still: `${id}.rejected` },
              ]}
              shots={[
                { at: 0, box: grow(click.box, 200), s: 1.35, fx: 1100 },
                { at: 0.55, box: click.box, s: 2.4, d: 0.3 },
                { at: no - 0.05, box: shown.box, s: 2.9, d: 0.05, fx: 940, fy: 380 },
                { at: safe - 0.1, box: unchanged, s: 2.9, d: 0.25, fx: 940, fy: 400 },
              ]}
            >
              {(s) => (
                <>
                  <Callout s={s} box={shown.box} at={no + 0.15} until={safe - 0.1} />
                  <Callout s={s} box={unchanged} at={safe + 0.15} label="Your savings: unchanged" side="bottom" pad={2} />
                </>
              )}
            </Screen>
          </AbsoluteFill>
          {t >= post && t < no && (
            <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 45%, #5b0f18, ${C.ink} 75%)` }}>
              <Rise text="Fake price posted" at={post + 0.1} size={130} color={C.cream} style={{ position: "absolute", top: 80, width: "100%", textAlign: "center" }} />
              <svg viewBox="0 0 1600 400" style={{ position: "absolute", left: 160, top: 250, width: 1600, height: 560, overflow: "visible" }}>
                <path d="M900 328L1600 320" fill="none" stroke={C.cream} strokeOpacity="0.35" strokeWidth="5" strokeDasharray="14 14" />
                <path d={`M0 340L900 328L${900 + 500 * climb} ${328 - 300 * climb}`} fill="none" stroke={C.redSoft} strokeOpacity="0.4" strokeWidth="10" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <div style={{ position: "absolute", left: 0, right: 0, top: 360, textAlign: "center", fontFamily: F.mono, fontWeight: 500, fontSize: 260, lineHeight: 1, letterSpacing: "-0.05em", color: climb > 0.05 ? C.redSoft : C.cream }}>${(kept + (proposed - kept) * climb).toFixed(2)}</div>
              <Stamp at={plus} x={960} y={735} size={110} bg={C.red} rotate={-3}>+{Math.round((proposed / kept - 1) * 100)}%</Stamp>
              <Stamp at={said("S10", "yieldblox")} x={1500} y={830} size={46} bg={C.butter} color={C.ink}>the YieldBlox playbook</Stamp>
            </AbsoluteFill>
          )}
          <Flash at={hit} color={C.red} d={0.5} power={0.9} />
          <Flash at={no} d={0.4} power={0.9} />
          <Stamp at={no + 0.1} until={safe - 0.2} x={960} y={720} size={150} bg={C.red} rotate={-4}>REJECTED</Stamp>
        </Glitch>
      )}
      {t >= proof && t < cards[0] + 0.4 && (
        <AbsoluteFill style={{ transform: `translateX(${(1 - explorer) * 100}%)`, filter: explorer < 0.98 ? "url(#whip-x)" : undefined }}>
          <svg style={{ position: "absolute", width: 0, height: 0 }}>
            <filter id="whip-x"><feGaussianBlur stdDeviation={`${(1 - explorer) * 50} 0`} /></filter>
          </svg>
          <Screen parts={[{ at: 0, still: "c7b_explorer.tx" }]} shots={[{ at: proof, s: 1 }, { at: proof + 0.95, box: call, s: 2.2, d: 0.25, fx: 1060 }]}>
            {(s) => <Callout s={s} box={call} at={proof + 1.2} label="Rejected on-chain" side="top" />}
          </Screen>
        </AbsoluteFill>
      )}
      <Guard at={cards[0]} until={cards[1]} bg={C.cream} title="+5 bps/day cap" sub="The price can rise only as fast as a T-bill plausibly could">
        {(k) => (
          <>
            <line x1="0" y1="440" x2="1660" y2="440" stroke={C.ink} strokeWidth={3} strokeOpacity={0.25} />
            <path d="M0 420L1500 250" stroke={C.ok} {...draw(ramp(k, 0.3, 1.2))} />
            <path d="M620 350L900 30" stroke={C.red} {...draw(ramp(k, 1, 1.4, out))} />
            <g transform={`translate(930 10) scale(${pop(k, 1.4)})`} stroke={C.red} strokeWidth="14" strokeLinecap="round"><path d="M-30 -30L30 30M30 -30L-30 30" /></g>
            <text x="1230" y="210" style={{ ...text, fill: C.ok }} opacity={ramp(k, 1, 1.3)}>max +0.05%/day</text>
          </>
        )}
      </Guard>
      <Guard at={cards[1]} until={cards[2]} bg={C.butter} title="0.90–1.50 band" sub="Anything outside is refused">
        {(k) => {
          const w = 1660 * ramp(k, 0.2, 0.6, out);
          return (
            <>
              <rect x="0" y="90" width={w} height="260" fill="#fff" fillOpacity="0.6" />
              <line x1="0" y1="90" x2={w} y2="90" stroke={C.ink} strokeWidth="6" />
              <line x1="0" y1="350" x2={w} y2="350" stroke={C.ink} strokeWidth="6" />
              <text x="16" y="68" style={{ ...text, fill: C.ink }}>$1.50</text>
              <text x="16" y="410" style={{ ...text, fill: C.ink }}>$0.90</text>
              <path d="M0 280L1600 255" stroke={C.ok} {...draw(ramp(k, 0.4, 1.1))} />
            </>
          );
        }}
      </Guard>
      <Guard at={cards[2]} until={end + 1} bg={C.pink} title="Big drop → exit-only" sub="No new deposits. Savers can still leave.">
        {(k) => (
          <>
            <line x1="0" y1="440" x2="1660" y2="440" stroke={C.ink} strokeWidth={3} strokeOpacity={0.25} />
            <path d="M0 110L460 90L600 360L680 350" stroke={C.red} {...draw(ramp(k, 0.3, 1.1))} />
            {([["Deposits", "closed", C.red, 1.1], ["Withdrawals", "open", C.ok, 1.6]] as const).map(([a, b, color, at], i) => (
              <g key={a} transform={`translate(1240 ${130 + i * 170}) scale(${pop(k, at)})`}>
                <rect x="-380" y="-66" width="760" height="132" rx="14" fill="#fff" />
                <text x="-335" y="18" style={{ ...row, fill: C.ink }}>{a}</text>
                <text x="335" y="18" textAnchor="end" style={{ ...row, fill: color }}>{b}</text>
              </g>
            ))}
          </>
        )}
      </Guard>
    </AbsoluteFill>
  );
};

