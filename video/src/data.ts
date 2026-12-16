import raw from "./generated.json";

export type Word = { text: string; s: number; e: number };
export type Scene = { id: string; start: number; dur: number; voice: { src: string; at: number; from: number; len: number }[]; words: Word[] };
export type Box = [number, number, number, number];
type Ev = { t: number; type: string; label: string; box?: number[] };

export const DATA = raw as unknown as {
  fps: number;
  duration: number;
  voice: string;
  music: boolean;
  scenes: Scene[];
  captions: { s: number; e: number; lines: string[] }[];
  clips: Record<string, { duration: number; events: Ev[]; values?: Record<string, string | number> }>;
};
export const FPS = DATA.fps;

export const sceneOf = (id: string) => DATA.scenes.find((s) => s.id === id)!;

/** When a word is spoken, in seconds from the start of its scene. `n` picks a later occurrence. */
export const said = (id: string, word: string, n = 0) => {
  const hits = sceneOf(id).words.filter((w) => w.text.toLowerCase().replace(/[^a-z0-9%$-]/g, "").startsWith(word.toLowerCase()));
  if (!hits[n]) throw new Error(`${id}: "${word}" is not in the voice`);
  return hits[n].s;
};

/** A recorded moment: its time in the clip and the box of its element. */
export const ev = (clip: string, type: string, label?: string) => {
  const e = DATA.clips[clip]?.events.find((x) => x.type === type && (!label || x.label.includes(label)));
  if (!e) throw new Error(`${clip}: no event ${type} ${label ?? ""}`);
  return { t: e.t, box: (e.box ?? [0, 0, 1920, 1080]) as unknown as Box };
};
