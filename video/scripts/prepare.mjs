// Turns the recorded clips and the voice into one timeline for the edit (src/generated.json), fills public/,
// and writes the captions (out/rwasplash-demo.srt).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ff, loudness, ROOT, seconds } from "./ff.mjs";
import { FPS, PLAN } from "./plan.mjs";

const PUB = join(ROOT, "public");
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
for (const d of ["clips", "voice", "fonts"]) {
  rmSync(join(PUB, d), { recursive: true, force: true });
  mkdirSync(join(PUB, d), { recursive: true });
}
mkdirSync(join(ROOT, "out"), { recursive: true });

// fonts: the site's own files, and the two Google faces from their npm packages
const font = (from, name) => copyFileSync(join(ROOT, from), join(PUB, "fonts", name));
font("../web/src/app/fonts/gs-400.woff2", "gs-400.woff2");
font("../web/src/app/fonts/gs-500.woff2", "gs-500.woff2");
font("node_modules/@fontsource/italiana/files/italiana-latin-400-normal.woff2", "italiana.woff2");
font("node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2", "jb-500.woff2");

// clips
const CLIPS = join(ROOT, "capture", "out");
const clips = {};
for (const f of readdirSync(CLIPS)) {
  if (/error/.test(f)) continue;
  if (/\.(mp4|png)$/.test(f)) copyFileSync(join(CLIPS, f), join(PUB, "clips", f));
  if (f.endsWith(".events.json")) {
    const { clip, duration, events, values } = read(join(CLIPS, f));
    clips[clip] = { duration, events, values };
  }
}

// the logo holds its last frame after the intro
ff(["-sseof", "-0.05", "-i", join(CLIPS, "c1_intro.mp4"), "-frames:v", "1", "-update", "1", join(PUB, "clips", "c1_intro.end.png")]);

// voice: your own recording wins, scene by scene
const script = read(join(ROOT, "voice", "script.json"));
const ownFiles = readdirSync(join(ROOT, "voice", "own"));
let start = 0;
const modes = new Set();
const scenes = PLAN.map((plan) => {
  const { text } = script.find((s) => s.id === plan.id);
  const tokens = text.split(/\s+/);
  const own = ownFiles.find((f) => f.toLowerCase() === `${plan.id}.wav`.toLowerCase());
  const source = own ? join(ROOT, "voice", "own", own) : join(ROOT, "voice", `${plan.id}.mp3`);
  if (!existsSync(source)) throw new Error(`No voice for ${plan.id}: run "npm run voice" or add voice/own/${plan.id}.wav`);
  modes.add(own ? "own" : "edge-tts");
  // the same loudness for every scene, whoever speaks
  const gain = -16 - Number(loudness(source).input_i);
  const src = `voice/${plan.id}.wav`;
  ff(["-i", source, "-af", `volume=${gain.toFixed(2)}dB,alimiter=limit=0.89:level=false,aresample=48000,aformat=channel_layouts=stereo`, join(PUB, src)]);
  const total = seconds(join(PUB, src));

  let words;
  if (own) {
    // no word times in a recording: spread the words over it by their length
    const weight = tokens.map((t) => t.length + (/[.?!:]$/.test(t) ? 6 : /,$/.test(t) ? 3 : 1));
    const sum = weight.reduce((a, b) => a + b, 0);
    let at = 0;
    words = tokens.map((t, i) => {
      const w = { text: t, start: (at / sum) * total, end: ((at + t.length) / sum) * total };
      at += weight[i];
      return w;
    });
  } else {
    words = read(join(ROOT, "voice", `${plan.id}.json`)).words;
    if (words.length !== tokens.length) throw new Error(`${plan.id}: voice/script.json changed, run "npm run voice"`);
  }

  // split the voice between sentences, never inside one; a recording of your own plays in one piece
  const ends = words.flatMap((w, i) => (/[.?!]$/.test(w.text) ? [i] : []));
  const groups = [];
  if (own) groups.push({ first: 0, last: words.length - 1, at: plan.say[0][1] });
  else {
    let sentence = 0;
    let first = 0;
    for (const [count, at] of plan.say) {
      sentence += count;
      const last = ends[sentence - 1];
      groups.push({ first, last, at });
      first = last + 1;
    }
    if (first !== words.length) throw new Error(`${plan.id}: the plan does not cover every sentence`);
  }
  let free = 0;
  const voice = [];
  const spoken = [];
  groups.forEach((g) => {
    const gapBefore = g.first === 0 ? words[0].start : (words[g.first].start - words[g.first - 1].end) / 2;
    const gapAfter = g.last === words.length - 1 ? total - words[g.last].end : (words[g.last + 1].start - words[g.last].end) / 2;
    const from = words[g.first].start - gapBefore;
    const to = words[g.last].end + gapAfter;
    const at = Math.max(free, g.at - gapBefore);
    voice.push({ src, at, from, len: to - from });
    for (let i = g.first; i <= g.last; i++) spoken.push({ text: words[i].text, s: at + words[i].start - from, e: at + words[i].end - from });
    free = at + (words[g.last].end - from) + 0.12;
  });
  const dur = Math.ceil(Math.max(plan.min, spoken.at(-1).e + 0.55) * FPS) / FPS;
  const scene = { id: plan.id, start, dur, voice, words: spoken };
  start += dur;
  return scene;
});

// captions: at most two lines of 42 characters, cut at sentence ends first, then at commas, then evenly
const LINE = 42;
const wrap = (list) => {
  const text = list.map((w) => w.text).join(" ");
  if (text.length <= LINE) return [text];
  let best = null;
  for (let i = 1; i < list.length; i++) {
    const a = list.slice(0, i).map((w) => w.text).join(" ");
    const b = list.slice(i).map((w) => w.text).join(" ");
    if (a.length > LINE || b.length > LINE) continue;
    const score = Math.abs(a.length - b.length) - (/[,.:]$/.test(a) ? 10 : 0);
    if (!best || score < best.score) best = { score, lines: [a, b] };
  }
  return best?.lines ?? null;
};
const cut = (list) => {
  if (wrap(list)) return [list];
  let best = null;
  for (let i = 1; i < list.length; i++) {
    const a = list.slice(0, i);
    const score = Math.abs(i / list.length - 0.5) - (/[:]$/.test(a.at(-1).text) ? 0.3 : /,$/.test(a.at(-1).text) ? 0.25 : 0);
    if (!best || score < best.score) best = { score, i };
  }
  return [...cut(list.slice(0, best.i)), ...cut(list.slice(best.i))];
};
const captions = [];
for (const sc of scenes) {
  let sentence = [];
  const sentences = [];
  for (const w of sc.words) {
    sentence.push({ text: w.text, s: sc.start + w.s, e: sc.start + w.e });
    if (/[.?!]$/.test(w.text)) sentences.push(sentence), (sentence = []);
  }
  if (sentence.length) sentences.push(sentence);
  // very short neighbours share one caption ("Need cash? ...") when they are spoken together
  const parts = [];
  for (const s of sentences) {
    const prev = parts.at(-1);
    if (prev && s[0].s - prev.at(-1).e < 0.6 && wrap([...prev, ...s]) && [...prev, ...s].map((w) => w.text).join(" ").length <= 60) prev.push(...s);
    else parts.push([...s]);
  }
  for (const p of parts.flatMap(cut)) captions.push({ s: p[0].s - 0.06, e: p.at(-1).e + 0.35, lines: wrap(p) });
}
for (let i = 0; i < captions.length - 1; i++) if (captions[i].e > captions[i + 1].s || captions[i + 1].s - captions[i].e < 0.15) captions[i].e = captions[i + 1].s;

const stamp = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n, l = 2) => String(n).padStart(l, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
writeFileSync(join(ROOT, "out", "rwasplash-demo.srt"), captions.map((c, i) => `${i + 1}\n${stamp(c.s)} --> ${stamp(c.e)}\n${c.lines.join("\n")}\n`).join("\n"));

const music = existsSync(join(ROOT, "assets", "music.mp3"));
if (music) copyFileSync(join(ROOT, "assets", "music.mp3"), join(PUB, "music.mp3"));
else rmSync(join(PUB, "music.mp3"), { force: true });

writeFileSync(join(ROOT, "src", "generated.json"), JSON.stringify({ fps: FPS, duration: start, voice: [...modes].join(" + "), music, scenes, captions, clips }, null, 1));
console.log(`timeline: ${start.toFixed(1)} s (${Math.floor(start / 60)}:${String(Math.round(start % 60)).padStart(2, "0")}), voice ${[...modes].join(" + ")}, ${captions.length} captions, music ${music ? "yes" : "no"}`);
for (const s of scenes) console.log(`  ${s.id} ${s.start.toFixed(1).padStart(6)} +${s.dur.toFixed(1)}  voice ${s.voice.map((v) => v.at.toFixed(1) + "-" + (v.at + v.len).toFixed(1)).join(" ")}`);
