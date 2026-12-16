// npm run render                       the whole video: out/rwasplash-demo.mp4
// node scripts/render.mjs --at 12.5,40 single frames at these seconds: out/frames/ (a quick look, no video)
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { ff, loudness, ROOT } from "./ff.mjs";

const OUT = join(ROOT, "out");
const { scenes, fps } = JSON.parse(readFileSync(join(ROOT, "src", "generated.json"), "utf8"));
// the headless Chromium that Playwright already installed for the capture
const server = await chromium.launchServer();
const browserExecutable = server.process().spawnfile;
await server.close();
const serveUrl = await bundle({ entryPoint: join(ROOT, "src", "index.ts"), publicDir: join(ROOT, "public") });
const chromiumOptions = { gl: "angle" };
const composition = await selectComposition({ serveUrl, id: "demo", chromiumOptions, browserExecutable });

const arg = process.argv.indexOf("--at");
if (arg > 0) {
  mkdirSync(join(OUT, "frames"), { recursive: true });
  for (const s of process.argv[arg + 1].split(",")) {
    const output = join(OUT, "frames", `${Number(s).toFixed(2).padStart(6, "0")}.jpg`);
    await renderStill({ serveUrl, composition, output, frame: Math.round(Number(s) * fps), imageFormat: "jpeg", jpegQuality: 88, chromiumOptions, browserExecutable });
  }
  process.exit(0);
}

const raw = join(OUT, "raw.mp4");
let shown = -1;
await renderMedia({
  serveUrl,
  composition,
  codec: "h264",
  crf: 18,
  x264Preset: "veryfast",
  pixelFormat: "yuv420p",
  colorSpace: "bt709",
  imageFormat: "jpeg",
  jpegQuality: 95,
  audioCodec: "aac",
  audioBitrate: "320k",
  concurrency: 8,
  outputLocation: raw,
  chromiumOptions,
  browserExecutable,
  onProgress: ({ progress }) => {
    const p = Math.floor(progress * 10);
    if (p > shown) console.log(`render ${(shown = p) * 10} %`);
  },
});

// loudness: a limiter takes the few effect peaks, then one fixed gain to -14 LUFS (two passes, so no pumping)
const final = join(OUT, "rwasplash-demo.mp4");
const wav = join(OUT, "mix.wav");
const gain = (target, file) => target - Number(loudness(file).input_i);
ff(["-i", raw, "-vn", "-af", `volume=${gain(-14, raw).toFixed(2)}dB,alimiter=limit=0.8:attack=3:release=60:level=false`, "-ar", "48000", wav]);
ff(["-i", raw, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", `volume=${gain(-14, wav).toFixed(2)}dB,alimiter=limit=0.86:attack=3:release=60:level=false`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", final]);
rmSync(raw);
rmSync(wav);

// one frame from the middle of every scene
rmSync(join(OUT, "stills"), { recursive: true, force: true });
mkdirSync(join(OUT, "stills"), { recursive: true });
for (const s of scenes) ff(["-ss", (s.start + s.dur / 2).toFixed(3), "-i", final, "-frames:v", "1", "-q:v", "2", join(OUT, "stills", `${s.id}.jpg`)]);
console.log(`done: ${final}`);
