// Sound effects, made from noise and sine waves with ffmpeg. Nothing is downloaded.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ff, ROOT } from "./ff.mjs";

const OUT = join(ROOT, "public", "sfx");
mkdirSync(OUT, { recursive: true });
const finish = (peak) => `alimiter=limit=${peak}:level=false,aresample=48000,aformat=channel_layouts=stereo`;

// whoosh: three bands of noise that swell one after the other, low to high
const band = (i, f, w, at, width, gain) => `[${i}]bandpass=f=${f}:w=${w},volume='${gain}*exp(-pow((t-${at})/${width},2))':eval=frame[b${i}]`;
for (const [name, len, k] of [["whoosh", 0.6, 1], ["whoosh-long", 1.1, 1.8]]) {
  ff([
    ...[1, 2, 3].flatMap((s) => ["-f", "lavfi", "-i", `anoisesrc=d=${len}:c=pink:r=48000:a=0.9:seed=${s * 11}`]),
    "-filter_complex",
    `${band(0, 420, 380, 0.18 * k, 0.12 * k, 6)};${band(1, 1300, 900, 0.26 * k, 0.1 * k, 7)};${band(2, 3800, 2600, 0.33 * k, 0.08 * k, 6)};[b0][b1][b2]amix=inputs=3:normalize=0,afade=t=out:st=${len - 0.12}:d=0.12,${finish(0.9)}`,
    join(OUT, `${name}.wav`),
  ]);
}
// click: a tiny knock
ff(["-f", "lavfi", "-i", "aevalsrc='0.8*sin(2*PI*1900*t)*exp(-t*160)+0.6*sin(2*PI*640*t)*exp(-t*90)+0.35*(random(0)-0.5)*exp(-t*300)':d=0.12:s=48000", "-af", finish(0.9), join(OUT, "click.wav")]);
// impact: a low drum whose pitch falls from about 120 to 42 Hz
ff(["-f", "lavfi", "-i", "aevalsrc='0.95*sin(2*PI*(42*t+78/9*(1-exp(-9*t))))*exp(-t*4.2)+0.3*(random(0)-0.5)*exp(-t*45)':d=1.1:s=48000", "-af", `afade=t=out:st=0.9:d=0.2,${finish(0.95)}`, join(OUT, "impact.wav")]);
// glitch: thin square tones, gated and re-pitched every 1/28 s
ff(["-f", "lavfi", "-i", "aevalsrc='0.5*gt(mod(floor(t*28)*7,5),1)*(2*gt(sin(2*PI*(700+420*mod(floor(t*28)*3,7))*t),0)-1)*(1-t/0.55)+0.25*(random(0)-0.5)*gt(mod(floor(t*56)*5,7),3)*(1-t/0.55)':d=0.55:s=48000", "-af", `highpass=f=900,lowpass=f=7000,${finish(0.6)}`, join(OUT, "glitch.wav")]);
// pop: a soft rising blip for labels
ff(["-f", "lavfi", "-i", "aevalsrc='0.7*sin(2*PI*(420*t+1500*t*t))*exp(-t*26)':d=0.2:s=48000", "-af", finish(0.8), join(OUT, "pop.wav")]);
console.log("sfx: whoosh, whoosh-long, click, impact, glitch, pop");
