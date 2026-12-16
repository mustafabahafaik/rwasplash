import { AbsoluteFill, Easing } from "remotion";
import { type Box, DATA, ev, said } from "../data";
import { Callout, Flash, out, pop, ramp, Rise, Screen, Stamp, useT } from "../lib";
import { C, F, NIGHT } from "../theme";

export const grow = ([x, y, w, h]: Box, p: number): Box => [x - p, y - p, w + 2 * p, h + 2 * p];

// ---------------------------------------------------------------- S06  passkey

const ARCS = [
  "M30 78C22 62 22 38 40 26C62 12 88 28 88 54C88 66 87 76 84 86",
  "M42 90C34 72 33 50 44 41C56 31 74 40 75 56C75.5 70 74 84 69 96",
  "M56 98C49 82 47 66 49 59C52 50 62 52 63 60C64 74 62 88 58 98",
  "M22 62C18 34 36 12 60 12C78 12 92 22 98 38",
];
const Fingerprint = ({ t, at, done }: { t: number; at: number; done: number }) => (
  <svg width="250" height="250" viewBox="0 0 120 112">
    {ARCS.map((d, i) => (
      <path key={d} d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - ramp(t, at + i * 0.13, at + 0.75 + i * 0.13)} fill="none" stroke={t > done + 0.1 ? C.ok : C.pinkStrong} strokeWidth="5" strokeLinecap="round" />
    ))}
    {t < done && <rect x="14" width="92" height="3" rx="1.5" fill={C.pink} y={56 + 44 * Math.sin((t - at) * 4.5)} opacity={ramp(t, at + 0.5, at + 0.8)} />}
  </svg>
);

export const S06 = () => {
  const t = useT();
  const id = "c3_passkey";
  const click = ev(id, "click");
  const sent = ev(id, "tx_sent").t;
  const shown = ev(id, "result_shown");
  const card: Box = [80, 125, 620, 480];
  const key = 1.75;
  const keyEnd = 4.7;
  const back = 7.2;
  const still = back + DATA.clips[id].duration - shown.t - 0.1;
  const wide = said("S06", "you", 1) - 0.1; // "You never touch XLM"
  const over = ramp(t, key, key + 0.25) * (1 - ramp(t, keyEnd, keyEnd + 0.25));
  const tap = pop(t, key + 0.05) * (1 - ramp(t, keyEnd, keyEnd + 0.2));
  const ok = keyEnd - 0.9;
  return (
    <AbsoluteFill>
      <Screen
        blur={over * 12}
        parts={[
          { at: 0, clip: id, from: click.t - 1.5, to: click.t + 0.2, until: 1.7 },
          { at: 1.7, clip: id, from: click.t + 0.2, to: sent, until: keyEnd },
          { at: keyEnd, clip: id, from: sent, to: shown.t - 0.05, until: back, tag: true },
          { at: back, clip: id, from: shown.t - 0.05, to: DATA.clips[id].duration - 0.15, until: still },
          { at: still, still: `${id}.connected` },
        ]}
        shots={[
          { at: 0, s: 1 },
          { at: 0.55, box: click.box, s: 1.9, d: 0.45, fx: 800 },
          { at: keyEnd, box: card, s: 1.55, d: 0.3 },
          { at: back, s: 1.02, d: 0.25 },
          { at: back + 0.9, box: shown.box, s: 2.3, d: 0.25, fx: 1250, fy: 260 },
          { at: wide, s: 1.04, d: 0.3 },
        ]}
      >
        {(s) => <Callout s={s} box={shown.box} at={back + 1.1} until={wide} label="Stellar smart account" side="bottom" dx={-60} />}
      </Screen>
      {over > 0 && (
        <AbsoluteFill style={{ background: `rgb(27 22 34 / ${0.35 * over})` }}>
          <div style={{ position: "absolute", left: 960, top: 470, transform: `translate(-50%, -50%) scale(${tap})`, width: 700, boxSizing: "border-box", background: "#fff", borderRadius: 28, padding: "52px 40px 46px", textAlign: "center", boxShadow: "0 40px 120px rgb(27 22 34 / 0.45)" }}>
            <Fingerprint t={t} at={key + 0.2} done={ok} />
            <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 52, color: C.ink, marginTop: 22 }}>Passkey</div>
            <div style={{ fontFamily: F.sans, fontWeight: 500, fontSize: 34, marginTop: 10, color: t > ok ? C.ok : C.muted }}>{t > ok ? "confirmed" : "confirm with your fingerprint"}</div>
          </div>
        </AbsoluteFill>
      )}
      <Stamp at={said("S06", "openzeppelin")} until={back - 0.15} x={1420} y={780} size={46} bg={C.butter} color={C.ink}>Fees paid by OpenZeppelin Channels</Stamp>
      <Stamp at={back + 0.15} x={400} y={430} size={62}>No wallet</Stamp>
      <Stamp at={back + 1.2} x={470} y={560} size={62}>No seed phrase</Stamp>
      <Stamp at={said("S06", "never")} x={440} y={710} size={104} bg={C.pink} color={C.ink} rotate={-3}>0 XLM</Stamp>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S07  deposit

export const S07 = () => {
  const id = "c4_deposit";
  const faucet = ev(id, "click", "Get test");
  const got = ev(id, "result_shown", "test USDC");
  const amount = ev(id, "click", "amount");
  const you = ev(id, "show", "you get");
  const dep = ev(id, "click", "Deposit");
  const done = ev(id, "result_shown", "deposited");
  const form: Box = [80, 580, 600, 380];
  const line: Box = [you.box[0], you.box[1], 212, you.box[3]];
  const savings = ev(id, "show", "savings").box;
  const nav: Box = [savings[0] + 310, savings[1], savings[2], savings[3]];
  const a = 1.25 + got.t - faucet.t + 0.3;
  const b = said("S07", "you") + 0.1;
  const share = said("S07", "its") + 0.1;
  return (
    <Screen
      parts={[
        { at: 0, clip: id, from: faucet.t - 1.25, to: got.t + 0.3, until: a },
        { at: a, clip: id, from: amount.t - 0.8, to: you.t + 0.1, until: b },
        { at: b, still: `${id}.preview` },
        { at: 7.7, clip: id, from: dep.t - 0.7, to: dep.t + 0.4, until: 8.8 },
        { at: 8.8, clip: id, from: dep.t + 0.4, to: done.t - 0.05, until: 10.2, tag: true },
        { at: 10.2, clip: id, from: done.t - 0.05, to: done.t + 1.2, until: share },
        { at: share, still: `${id}.deposited` },
      ]}
      shots={[
        { at: 0, box: [1340, 445, 500, 220], s: 1.5, fx: 1000 },
        { at: 0.5, box: [1340, 445, 500, 220], s: 2.1, d: 0.3 },
        { at: a, box: form, s: 1.75, d: 0.28 },
        { at: b, box: line, s: 3.1, d: 0.25, fx: 900 },
        { at: 7.7, box: form, s: 1.75, d: 0.25 },
        { at: 10.2, box: done.box, s: 2.1, d: 0.25 },
        { at: share, box: [savings[0], savings[1], savings[2] * 2 + 20, savings[3]], s: 2.15, d: 0.28 },
      ]}
    >
      {(s) => (
        <>
          <Callout s={s} box={line} at={b + 0.25} until={7.7} label="your share of the vault" side="right" />
          <Callout s={s} box={savings} at={share + 0.35} pad={-2} />
          <Callout s={s} box={nav} at={said("S07", "nav") - 0.3} pad={-2} label="set by the issuer" side="bottom" />
        </>
      )}
    </Screen>
  );
};

// ---------------------------------------------------------------- S08  thirty days later

export const S08 = () => {
  const t = useT();
  const id = "c5_advance";
  const click = ev(id, "click");
  const sent = ev(id, "tx_sent").t;
  const grew = ev(id, "result_shown");
  const rewards = ev(id, "show", "rewards");
  const reveal = said("S08", "the") - 0.2;
  const glide = said("S08", "sponsors") - 0.5;
  const top = rewards.box[1];
  const earned: Box = [690, top + 112, 582, 58];
  const vest: Box = [690, top + 176, 582, 44];
  const over = ramp(t, 2.1, 2.35) * (1 - ramp(t, reveal - 0.25, reveal));
  const spin = ramp(t, 2.2, reveal - 0.3, Easing.inOut(Easing.quad));
  const go = 1.5 + sent - click.t;
  return (
    <AbsoluteFill>
      <Screen
        blur={over * 9}
        parts={[
          { at: 0, clip: id, from: click.t - 1.5, to: sent, until: go },
          { at: go, clip: id, from: sent, to: grew.t - 0.02, until: reveal, tag: true },
          { at: reveal, still: `${id}.grew` },
          { at: glide, clip: id, from: rewards.t - 1.25, to: rewards.t + 0.05, until: glide + 1 },
          { at: glide + 1, still: `${id}.rewards` },
        ]}
        shots={[
          { at: 0, box: grow(click.box, 200), s: 1.35, fx: 1100 },
          { at: 0.6, box: click.box, s: 2.3, d: 0.3, fx: 1000 },
          { at: reveal - 0.05, box: grew.box, s: 2.4, d: 0.05, fy: 400 },
          { at: reveal + 1.4, box: grew.box, s: 3.2, d: 0.25, fy: 400 },
          { at: glide, s: 1.05, d: 0.35 },
          { at: glide + 1.25, box: [690, top + 70, 600, 230], s: 2.3, d: 0.28 },
        ]}
      >
        {(s) => (
          <>
            <Callout s={s} box={grew.box} at={reveal + 0.3} until={glide} />
            <Callout s={s} box={earned} at={glide + 1.6} pad={4} label="sponsor rewards" side="top" />
            <Callout s={s} box={vest} at={said("S08", "unlock")} pad={4} label="unlock over 90 days" side="bottom" />
          </>
        )}
      </Screen>
      {over > 0.01 && (
        <AbsoluteFill style={{ background: "rgb(27 22 34 / 0.6)", opacity: over }}>
          <svg viewBox="-100 -100 200 200" style={{ position: "absolute", left: 640, top: 130, width: 640, height: 640 }}>
            <circle r="88" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="5" />
            <circle r="88" fill="none" stroke={C.butter} strokeWidth="5" strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - spin} transform="rotate(-90)" />
            {Array.from({ length: 30 }, (_, i) => (
              <line key={i} y1="-76" y2="-70" stroke={i / 30 < spin ? C.pink : "#fff"} strokeOpacity={i / 30 < spin ? 1 : 0.25} strokeWidth="2.5" transform={`rotate(${i * 12})`} />
            ))}
          </svg>
          <div style={{ position: "absolute", left: 0, right: 0, top: 345, textAlign: "center", fontFamily: F.mono, fontWeight: 500, fontSize: 180, lineHeight: 1, letterSpacing: "-0.05em", color: C.cream }}>+{Math.round(30 * spin)}</div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 535, textAlign: "center", fontFamily: F.sans, fontWeight: 500, fontSize: 48, color: C.cream }}>days</div>
        </AbsoluteFill>
      )}
      <Stamp at={said("S08", "so") - 0.1} until={glide} x={960} y={720} size={150} bg={C.pink} color={C.ink} rotate={-2}>
        <span style={{ fontFamily: F.mono, letterSpacing: "-0.04em" }}>{DATA.clips[id].values!.gain}</span>
      </Stamp>
      <Flash at={reveal} color={C.butter} power={0.6} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- S09  cash out

const Queue = ({ at }: { at: number }) => {
  const now = useT();
  const t = now - at;
  const gone = t < 1 ? 0 : (t - 1) / 0.85;
  const n = Math.floor(gone);
  const shift = n + ramp(gone - n, 0, 0.45);
  return (
    <AbsoluteFill style={{ background: NIGHT, transform: `translateX(${(1 - ramp(t, 0, 0.3, out)) * 100}%)` }}>
      <Rise text="FIFO queue" at={at + 0.15} size={190} color={C.cream} style={{ position: "absolute", left: 130, top: 100 }} />
      <Rise text="first in, first out" at={at + 0.45} size={54} font={F.sans} color={C.lavender} style={{ position: "absolute", left: 140, top: 325 }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 545, height: 4, background: "rgb(255 255 255 / 0.14)" }} />
      {Array.from({ length: 10 }, (_, i) => {
        const paid = i < shift - 0.3;
        const next = !paid && i < shift + 0.7;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: 520 + (i - shift) * 300,
              top: 547,
              transform: `translate(-50%, -50%) scale(${pop(t, 0.2 + i * 0.07)})`,
              width: 240,
              height: 160,
              borderRadius: 18,
              background: paid ? C.ok : next ? C.butter : "#2E2638",
              color: paid ? "#fff" : next ? C.ink : C.cream,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: F.mono,
              fontWeight: 500,
              fontSize: 60,
            }}
          >
            #{i + 1}
            <span style={{ fontFamily: F.sans, fontSize: 30 }}>{paid ? "paid" : next ? "next" : "waiting"}</span>
          </div>
        );
      })}
      <Stamp at={said("S09", "guardian")} x={960} y={800} size={64} bg={C.pink} color={C.ink}>The guardian can never pause it</Stamp>
    </AbsoluteFill>
  );
};

export const S09 = () => {
  const id = "c6_withdraw";
  const t = useT();
  const amount = ev(id, "click", "amount");
  const fee = ev(id, "show", "fee");
  const go = ev(id, "click", "Withdraw");
  const done = ev(id, "result_shown");
  const left = ev(id, "show", "left");
  const form: Box = [700, 120, 600, 420];
  const queue = said("S09", "bigger") - 0.35;
  return (
    <AbsoluteFill>
      <Screen
        parts={[
          { at: 0, clip: id, from: amount.t - 0.5, to: fee.t + 0.2, until: 1.6 },
          { at: 1.6, clip: id, from: go.t - 0.75, to: go.t + 0.25, until: 2.6 },
          { at: 2.6, clip: id, from: go.t + 0.25, to: done.t - 0.02, until: 3.7, tag: true },
          { at: 3.7, still: `${id}.withdrawn` },
        ]}
        shots={[
          { at: 0, box: form, s: 1.55 },
          { at: 0.9, box: grow(fee.box, 30), s: 2.1, d: 0.25 },
          { at: 2.6, box: form, s: 1.6, d: 0.3 },
          { at: 3.7, box: done.box, s: 2.3, d: 0.22, fy: 400 },
          { at: 5.2, box: left.box, s: 2.55, d: 0.25, fy: 440 },
        ]}
      >
        {(s) => (
          <>
            <Callout s={s} box={fee.box} at={1.1} until={2.6} label="0.1% fee" pad={6} side="top" />
            <Callout s={s} box={left.box} at={5.35} label="Daily limit" side="top" pad={6} />
          </>
        )}
      </Screen>
      <Stamp at={3.8} until={5.1} x={960} y={720} size={110} bg={C.pink} color={C.ink} rotate={-2}>Instant</Stamp>
      {t >= queue && <Queue at={queue} />}
    </AbsoluteFill>
  );
};
