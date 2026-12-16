import { AbsoluteFill } from "remotion";
import { type Box, ev, said } from "../data";
import { Callout, Count, Logo, out, pop, ramp, Rise, Screen, Stamp, Tag, useT } from "../lib";
import { C, F, NIGHT, PAPER } from "../theme";

// ---------------------------------------------------------------- S11  savers, not bots

const Bot = ({ size, color }: { size: number; color: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color} fillRule="evenodd">
    <path d="M11 4.5V6H6a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V9a3 3 0 0 0-3-3h-5V4.500a1.600 1.600 0 1 0-2 0ZM8.500 11a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400Zm7 0a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400Z" />
  </svg>
);

export const S11 = () => {
  const t = useT();
  const id = "c8_usage";
  const click = ev(id, "click");
  const roi = ev(id, "show", "bot return");
  const split = said("S11", "bonus") + 0.5;
  const ours = said("S11", "ours") - 0.2;
  const L = ramp(t, split, split + 0.3, out);
  const R = ramp(t, split + 0.12, split + 0.42, out);
  const focus = ramp(t, ours, ours + 0.3);
  return (
    <AbsoluteFill>
      <Screen
        parts={[
          { at: 0, clip: id, from: click.t - 0.3, to: roi.t, until: 3 },
          { at: 3, still: `${id}.calculator` },
        ]}
        shots={[
          { at: 0, box: [80, 640, 960, 400], s: 1.3, fy: 500 },
          { at: 0.9, box: click.box, s: 2, d: 0.25, fx: 760, fy: 330 },
          { at: 2.7, box: [roi.box[0] + roi.box[2] - 260, roi.box[1], 260, roi.box[3]], s: 3, d: 0.25, fx: 1180 },
        ]}
      >
        {(s) => <Callout s={s} box={roi.box} at={3.0} pad={5} />}
      </Screen>
      {t >= split && (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: 960 - 130 * focus, height: 1080, overflow: "hidden", background: "#3A0F17", transform: `translateY(${(1 - L) * -100}%)` }}>
            <div style={{ position: "absolute", left: 80, top: 90, width: 800, opacity: 1 - 0.4 * focus }}>
              <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 60, color: C.cream }}>Fixed $5 bonus</div>
              <Count at={Math.max(said("S11", "nineteen") - 0.2, split + 0.2)} d={0.9} to={19} format={(v) => `${Math.round(v)}×`} size={300} color={C.redSoft} style={{ marginTop: 50, transformOrigin: "0 50%" }} />
              <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 46, color: C.cream, marginTop: 24 }}>what bots earn on their cost</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 46, width: 720 }}>
                {Array.from({ length: 27 }, (_, i) => (
                  <div key={i} style={{ transform: `scale(${pop(t, split + 0.3 + i * 0.045)})`, height: 66 }}><Bot size={66} color={C.redSoft} /></div>
                ))}
              </div>
            </div>
          </div>
          <div style={{ position: "absolute", right: 0, top: 0, width: 960 + 130 * focus, height: 1080, overflow: "hidden", background: PAPER, transform: `translateY(${(1 - R) * 100}%)` }}>
            <div style={{ position: "absolute", left: 90, top: 90 }}>
              <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 60, color: C.ink }}>Balance × time</div>
              {t >= ours && (
                <>
                  <Count at={ours + 0.1} d={0.8} from={19} to={0} format={(v) => `${Math.round(v)}`} size={300} color={C.ok} style={{ marginTop: 50, transformOrigin: "0 50%" }} />
                  <Rise text="gain from splitting accounts" at={ours + 0.6} size={46} font={F.sans} style={{ marginTop: 24 }} />
                  {/* one balance, or the same balance cut in ten: the same bar */}
                  <div style={{ marginTop: 50, display: "grid", gridTemplateColumns: "240px 600px", rowGap: 24, alignItems: "center", fontFamily: F.sans, fontWeight: 500, fontSize: 36, color: C.ink }}>
                    <span>1 account</span>
                    <div style={{ height: 56, width: 600 * ramp(t, ours + 0.9, ours + 1.5, out), background: C.ok, borderRadius: 4 }} />
                    <span>10 accounts</span>
                    <div style={{ display: "flex", gap: 6, width: 600 }}>
                      {Array.from({ length: 10 }, (_, i) => (
                        <div key={i} style={{ flex: 1, height: 56, background: C.ok, opacity: 0.75, borderRadius: 4, transform: `scale(${pop(t, ours + 1.5 + i * 0.07)})` }} />
                      ))}
                    </div>
                  </div>
                  <Stamp at={said("S11", "nothing")} x={760} y={280} size={58} bg={C.ok} rotate={-3}>same reward</Stamp>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S12  why Stellar

const ICONS = [
  <g key="a"><circle cx="50" cy="50" r="27" fill="url(#g)" /><path d="M4 62C20 78 84 58 96 38M96 38C90 26 76 30 68 32M4 62C2 50 14 46 23 43" /></g>,
  <g key="b"><rect x="12" y="14" width="34" height="34" rx="5" /><rect x="54" y="14" width="34" height="34" rx="5" fill="url(#g)" /><rect x="33" y="54" width="34" height="34" rx="5" /></g>,
  <g key="c"><circle cx="32" cy="50" r="22" fill="url(#g)" /><circle cx="26" cy="50" r="5" /><path d="M54 50H94M78 50V66M90 50V62" /></g>,
  <g key="d"><path d="M58 6L22 56H48L40 94L80 40H53Z" fill="url(#g)" /></g>,
];

export const S12 = () => {
  const t = useT();
  const cards: [number, string, string, string][] = [
    [said("S12", "the") - 0.25, "The asset lives here", "$11.9M of USTRY, issued on Stellar", C.butter],
    [said("S12", "soroban") - 0.25, "Soroban + USDC/USTRY", "One contract holds and moves both", C.pink],
    [said("S12", "passkeys") - 0.25, "Passkeys + sponsored fees", "Nobody needs XLM to start", C.lavender],
    [said("S12", "low") - 0.25, "Low fees, instant exits", "Taking out $20 makes sense", C.cream],
  ];
  return (
    <AbsoluteFill style={{ background: NIGHT }}>
      <Rise text="Why Stellar?" at={0.15} size={300} color={C.cream} style={{ position: "absolute", top: 310, width: "100%", textAlign: "center" }} />
      {cards.map(([at, title, sub, bg], i) => {
        if (t < at || (cards[i + 1] && t > cards[i + 1][0] + 0.3)) return null;
        const p = ramp(t, at, at + 0.26, out);
        const icon = pop(t, at + 0.12);
        return (
          <AbsoluteFill key={title} style={{ background: bg, transform: i % 2 ? `translateX(${(1 - p) * 100}%)` : `translateY(${(1 - p) * 100}%)` }}>
            <div style={{ position: "absolute", left: 130, top: 100, fontFamily: F.mono, fontWeight: 500, fontSize: 44, color: C.ink, opacity: 0.6 }}>{i + 1}/4</div>
            <svg viewBox="0 0 100 100" fill="none" stroke={C.ink} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" style={{ position: "absolute", right: 150, top: 70, width: 420, height: 420, transform: `scale(${icon}) rotate(${(1 - icon) * -30 + (t - at) * 2}deg)` }}>
              <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor={i === 1 ? C.butter : C.pink} /></linearGradient></defs>
              {ICONS[i]}
            </svg>
            <Rise text={title} at={at + 0.12} size={[180, 148, 148, 180][i]} step={0.08} style={{ position: "absolute", left: 120, top: 520, whiteSpace: "nowrap" }} />
            <Rise text={sub} at={at + 0.5} size={54} font={F.sans} step={0.04} style={{ position: "absolute", left: 130, top: 760 }} />
          </AbsoluteFill>
        );
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S13  proof of work

export const S13 = () => {
  const t = useT();
  const id = "c9_readme";
  const badges = ev(id, "show", "badges");
  const turn = said("S13", "savings") - 0.4;
  const chips = said("S13", "backed") - 0.1;
  const line: Box = [badges.box[0] + badges.box[2] / 2 - 400, badges.box[1], 800, badges.box[3]];
  const items = ["65 contract tests", "Randomized invariant test", "Testnet end-to-end", "CI on every push"];
  const dim = ramp(t, chips - 0.1, chips + 0.2);
  return (
    <AbsoluteFill>
      <Screen
        blur={dim * 7}
        parts={[
          { at: 0, clip: id, from: badges.t - 1.95, /* after the commit line with the account name has scrolled away */ to: badges.t + 0.4, until: 2.6 },
          { at: 2.6, still: `${id}.readme` },
        ]}
        shots={[
          { at: 0, box: [line[0], 0, 800, 1080], s: 1.62 },
          { at: turn, box: line, s: 2.2, d: 0.3, fy: 620 },
        ]}
      >
        {(s) => <Callout s={s} box={line} at={turn + 0.35} until={chips} pad={4} />}
      </Screen>
      <Stamp at={said("S13", "not")} until={turn - 0.1} x={960} y={690} size={70}>Not a yield router.</Stamp>
      <Stamp at={said("S13", "lending") - 0.1} until={turn - 0.1} x={960} y={825} size={70}>Not a lending pool.</Stamp>
      {dim > 0 && (
        <AbsoluteFill style={{ background: `rgb(27 22 34 / ${0.78 * dim})` }}>
          {items.map((x, i) => {
            const at = chips + i * 0.42;
            return (
              <div key={x} style={{ position: "absolute", left: i % 2 ? 985 : 115, top: i < 2 ? 170 : 460, width: 820, height: 250, borderRadius: 20, background: [C.butter, C.pink, C.lavender, C.cream][i], transform: `scale(${pop(t, at)})`, display: "flex", alignItems: "center", gap: 30, padding: "0 40px", boxSizing: "border-box" }}>
                <svg width="84" height="84" viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
                  <circle cx="12" cy="12" r="11" fill={C.ok} />
                  <path d="M7 12.5L10.5 16L17 8.5" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - ramp(t, at + 0.15, at + 0.45)} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 52, lineHeight: 1.1, color: C.ink }}>{x}</span>
              </div>
            );
          })}
          <Rise text="Not a yield router. Not a lending pool." at={chips + 1.7} size={42} font={F.sans} color={C.cream} step={0.03} style={{ position: "absolute", top: 800, width: "100%", textAlign: "center" }} />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S14  the end card

const line = { position: "absolute", left: 0, right: 0, textAlign: "center", fontFamily: F.sans, fontWeight: 500, fontSize: 40 } as const;

export const S14 = () => {
  const t = useT();
  const end = said("S14", "rwasplash") - 0.45;
  const next: [string, string][] = [["etherfuse", "Etherfuse partner API"], ["audit", "Audit"], ["capped", "Capped mainnet pilot"]];
  const p = ramp(t, end, end + 0.4, out);
  return (
    <AbsoluteFill style={{ background: NIGHT }}>
      <Rise text="Next" at={0.2} size={220} color={C.cream} style={{ position: "absolute", left: 130, top: 70 }} />
      {next.map(([w, label], i) => {
        const at = said("S14", w) - 0.1;
        return (
          <div key={w} style={{ position: "absolute", left: 130, top: 370 + i * 165, display: "flex", alignItems: "center", gap: 40, opacity: t < at ? 0 : 1, transform: `translateX(${(1 - pop(t, at)) * 160}px)` }}>
            <span style={{ fontFamily: F.mono, fontWeight: 500, fontSize: 44, color: C.ink, background: [C.butter, C.pink, C.lavender][i], width: 92, height: 92, borderRadius: 46, display: "grid", placeItems: "center" }}>{i + 1}</span>
            <span style={{ fontFamily: F.display, fontSize: 112, color: C.cream, lineHeight: 1.1 }}>{label}</span>
          </div>
        );
      })}
      <AbsoluteFill style={{ background: PAPER, clipPath: `circle(${p * 115}% at 50% 45%)` }}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 80, textAlign: "center", transform: `scale(${1 + 0.008 * Math.max(0, t - end)})` }}>
          <Logo size={170} draw={ramp(t, end + 0.15, end + 0.9)} />
        </div>
        <Rise text="Treasury yield for your dollars." at={said("S14", "treasury") - 0.15} size={110} style={{ position: "absolute", top: 325, width: "100%", textAlign: "center" }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 492, display: "flex", justifyContent: "center", gap: 28 }}>
          <div style={{ transform: `scale(${pop(t, end + 0.9)})` }}><Tag size={48}>rwasplash.vercel.app</Tag></div>
          <div style={{ transform: `scale(${pop(t, end + 1.1)})` }}><Tag size={48} bg={C.butter} color={C.ink}>github.com/mustafabahafaik/rwasplash</Tag></div>
        </div>
        <div style={{ ...line, top: 650, color: C.ink, opacity: ramp(t, end + 1.3, end + 1.6) }}>Next: Etherfuse partner API · audit · capped mainnet pilot</div>
        <div style={{ ...line, top: 718, color: C.pinkStrong, opacity: ramp(t, end + 1.5, end + 1.8) }}>Looking for: a pilot sponsor</div>
        <div style={{ ...line, top: 868, fontSize: 28, color: C.muted, opacity: ramp(t, end + 1.5, end + 1.8) }}>Testnet demo · test funds only · not financial advice · not available to US persons</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
