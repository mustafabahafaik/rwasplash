// When each effect plays, in seconds of the whole video. They follow the voice and the recorded clicks.
import { DATA, ev, said, sceneOf } from "./data";

type Name = "whoosh" | "whoosh-long" | "click" | "impact" | "glitch" | "pop";
type Fx = { name: Name; at: number; gain?: number };

/** `t` seconds into a scene; `gain` in dB on top of the -14 dB every effect has. */
const fx = (id: string, name: Name, t: number, gain = 0): Fx => ({ name, at: sceneOf(id).start + t, gain });

const faucet = ev("c4_deposit", "result_shown", "test USDC").t - ev("c4_deposit", "click", "Get test").t;

export const SFX: Fx[] = [
  // a whoosh into every scene that moves in (S03 goes on from S02, S04 glitches in, S10 cuts)
  ...DATA.scenes.filter((s) => !["S01", "S03", "S04", "S10"].includes(s.id)).map((s) => fx(s.id, "whoosh", -0.2)),

  fx("S01", "whoosh-long", 0.1),
  fx("S01", "impact", 1.85, -3),

  fx("S02", "impact", 1.5),
  fx("S02", "impact", said("S02", "more") + 0.4),
  fx("S02", "whoosh", said("S02", "defi") + 0.4, -3),

  ...["seed", "gas", "complex", "markets"].map((w, i) => fx("S03", "impact", said("S03", w) - 0.03, -5 + i * 1.5)),

  fx("S04", "glitch", 0),
  fx("S04", "glitch", said("S04", "trade") + 0.28),
  fx("S04", "impact", said("S04", "lost") - 0.1, 3),
  fx("S04", "glitch", said("S04", "lost") + 1.2, -3),

  fx("S05", "impact", 1.0, 2),
  fx("S05", "pop", said("S05", "deposit")),
  fx("S05", "pop", said("S05", "earn")),
  fx("S05", "whoosh-long", 4.9),

  fx("S06", "click", 1.5),
  fx("S06", "pop", 1.8),
  fx("S06", "pop", 3.8),
  fx("S06", "whoosh", 7.05, -4),
  fx("S06", "pop", 7.35),
  fx("S06", "pop", 8.4),
  fx("S06", "impact", said("S06", "never"), -2),

  fx("S07", "click", 1.25),
  fx("S07", "click", 1.25 + faucet + 0.3 + 0.75),
  fx("S07", "whoosh", said("S07", "you") - 0.05, -4),
  fx("S07", "click", 8.4),
  fx("S07", "pop", 10.2),
  fx("S07", "whoosh", said("S07", "its") - 0.05, -4),

  fx("S08", "click", 1.5),
  fx("S08", "whoosh-long", 2.3),
  fx("S08", "impact", said("S08", "the") - 0.2),
  fx("S08", "impact", said("S08", "so") - 0.1, -2),
  fx("S08", "whoosh", said("S08", "sponsors") - 0.5, -3),
  fx("S08", "pop", said("S08", "unlock")),

  fx("S09", "click", 0.45),
  fx("S09", "click", 2.35),
  fx("S09", "impact", 3.8, -2),
  fx("S09", "pop", 5.35),
  fx("S09", "whoosh", said("S09", "bigger") - 0.45),
  fx("S09", "impact", said("S09", "guardian"), -4),

  fx("S10", "click", 1.5, 2),
  fx("S10", "glitch", 1.62, 3),
  fx("S10", "impact", said("S10", "plus")),
  fx("S10", "glitch", said("S10", "plus"), -2),
  fx("S10", "impact", said("S10", "rejects") - 0.1, 4),
  fx("S10", "glitch", said("S10", "rejects") - 0.08, -2),
  fx("S10", "whoosh", said("S10", "here") - 0.5),
  fx("S10", "pop", said("S10", "here") + 0.85),
  fx("S10", "whoosh", said("S10", "every") - 0.45),
  fx("S10", "whoosh", said("S10", "price", 1) - 0.55),
  fx("S10", "whoosh", said("S10", "big") - 0.5),

  fx("S11", "click", 0.3),
  fx("S11", "whoosh", said("S11", "bonus") + 0.35),
  fx("S11", "impact", said("S11", "nineteen") + 0.3),
  fx("S11", "impact", said("S11", "nothing"), -2),

  ...["the", "soroban", "passkeys", "low"].map((w) => fx("S12", "whoosh", said("S12", w) - 0.42)),

  fx("S13", "pop", said("S13", "not")),
  fx("S13", "pop", said("S13", "lending") - 0.1),
  ...[0, 1, 2, 3].map((i) => fx("S13", "pop", said("S13", "backed") - 0.1 + i * 0.42)),

  ...["etherfuse", "audit", "capped"].map((w) => fx("S14", "pop", said("S14", w) - 0.1)),
  fx("S14", "whoosh-long", said("S14", "rwasplash") - 0.8),
  fx("S14", "impact", said("S14", "rwasplash") + 0.1, -1),
];
