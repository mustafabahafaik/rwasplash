import ffmpeg from "ffmpeg-static";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Runs ffmpeg and returns what it printed (its reports go to stderr). */
export function ff(args, level = "error") {
  const r = spawnSync(ffmpeg, ["-y", "-hide_banner", "-nostats", "-v", level, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`);
  return r.stderr;
}

/** Integrated loudness, true peak and range of a file. */
export function loudness(file) {
  const out = ff(["-i", file, "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"], "info");
  return JSON.parse(out.slice(out.lastIndexOf("{"), out.lastIndexOf("}") + 1));
}

export function seconds(file) {
  const out = ff(["-i", file, "-f", "null", "-"], "info");
  const all = [...out.matchAll(/time=(\d+):(\d+):([\d.]+)/g)];
  const [, h, m, s] = all.at(-1) ?? [0, 0, 0, 0];
  return Number(h) * 3600 + Number(m) * 60 + Number(s);
}
