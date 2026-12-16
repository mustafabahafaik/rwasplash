// Measures the finished video: length, loudness, captions, stills. Exits with 1 when something is out of range.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { loudness, ROOT, seconds } from "./ff.mjs";

const OUT = join(ROOT, "out");
const video = join(OUT, "rwasplash-demo.mp4");
const { scenes, captions } = JSON.parse(readFileSync(join(ROOT, "src", "generated.json"), "utf8"));
let bad = 0;
const row = (ok, name, value) => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${value}`);
};

const len = seconds(video);
row(len >= 165 && len <= 175, "length (2:45 to 2:55)", `${Math.floor(len / 60)}:${(len % 60).toFixed(1).padStart(4, "0")}`);
console.log(`     size: ${(statSync(video).size / 1e6).toFixed(1)} MB`);
const l = loudness(video);
row(Math.abs(Number(l.input_i) + 14) <= 0.7, "loudness (target -14 LUFS)", `${l.input_i} LUFS`);
row(Number(l.input_tp) <= -0.5, "true peak", `${l.input_tp} dBTP`);
row(captions.every((c) => c.lines.length <= 2 && c.lines.every((x) => x.length <= 42)), "captions, 2 lines of 42 at most", `${captions.length} captions`);
row(captions.every((c, i) => c.e > c.s && (i === 0 || c.s >= captions[i - 1].e - 0.001)), "captions in order, no overlap", "checked");
row(scenes.every((s) => existsSync(join(OUT, "stills", `${s.id}.jpg`))), "one still per scene", `${scenes.length} scenes`);
process.exit(bad ? 1 : 0);
