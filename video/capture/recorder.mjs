// Records a page over CDP (Page.startScreencast, JPEG quality 92) and joins the frames with ffmpeg.
// Every frame carries its own timestamp, so waiting times and animations keep their real speed.
// Events (click, tx_sent, tx_confirmed, result_shown) are seconds from the first frame, with the box of the
// element they belong to: the edit cuts the waiting and aims its zooms from them.
import ffmpeg from "ffmpeg-static";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { W, H } from "./browser.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "out");
const TMP = join(HERE, "tmp");
mkdirSync(OUT, { recursive: true });

export const ff = (args) => execFileSync(ffmpeg, ["-y", "-v", "error", ...args], { stdio: ["ignore", "inherit", "inherit"] });

/** A numbered JPEG/PNG sequence to an mp4 with a fixed frame rate. */
export const sequenceToVideo = (pattern, fps, out) =>
  ff(["-framerate", String(fps), "-i", pattern, "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", "-vf", "scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", out]);

const SCREENCAST = { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 };

/** One CDP session per page, never detached: closing any session also switches the virtual authenticator off. */
const sessions = new WeakMap();
export const cdpFor = async (page) => {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  return sessions.get(page);
};

export class Recorder {
  constructor(page, name) {
    this.page = page;
    this.name = name;
    this.events = [];
    this.stills = [];
    this.frames = [];
    this.dir = join(TMP, name);
  }

  async start() {
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    this.cdp = await cdpFor(this.page);
    this.onFrame = ({ data, metadata, sessionId }) => {
      this.cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
      const file = join(this.dir, `${String(this.frames.length).padStart(6, "0")}.jpg`);
      this.frames.push({ file, at: metadata.timestamp });
      writeFileSync(file, Buffer.from(data, "base64"));
    };
    this.cdp.on("Page.screencastFrame", this.onFrame);
    this.zero = Date.now() / 1000;
    await this.cdp.send("Page.startScreencast", SCREENCAST);
  }

  /** Remember a moment; `box` is the element's rectangle on the page view. */
  mark(type, label, box) {
    const e = { type, label, at: Date.now() / 1000 };
    if (box) e.box = [box.x, box.y, box.width, box.height].map((v) => Math.round(v));
    this.events.push(e);
    console.log(`    ${this.name} +${(e.at - this.zero).toFixed(1)}s ${type} ${label}`);
  }

  /** A still at twice the resolution, for the moments the edit zooms into (the recording holds its last frame meanwhile). */
  async still(label) {
    const file = `${this.name}.${label}.png`;
    const live = this.cdp && !this.end;
    if (live) await this.cdp.send("Page.stopScreencast");
    const cdp = await cdpFor(this.page);
    const { cssVisualViewport: view } = await cdp.send("Page.getLayoutMetrics"); // the clip is measured from the top of the document
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: view.pageX, y: view.pageY, width: W, height: H, scale: 2 } });
    writeFileSync(join(OUT, file), Buffer.from(data, "base64"));
    this.stills.push({ label, file });
    if (live) await this.cdp.send("Page.startScreencast", SCREENCAST);
  }

  async stop() {
    const end = Date.now() / 1000;
    await this.cdp.send("Page.stopScreencast").catch(() => undefined);
    this.cdp.off("Page.screencastFrame", this.onFrame);
    this.end = end;
  }

  /** Writes out/<name>.mp4 (30 fps) and out/<name>.events.json. */
  save(extra = {}) {
    const f = this.frames;
    if (f.length < 2) throw new Error(`${this.name}: no frames recorded`);
    const t0 = f[0].at;
    const list = f.map((x, i) => `file '${x.file.replaceAll("\\", "/")}'\nduration ${Math.max(0.001, (f[i + 1]?.at ?? Math.max(this.end, x.at + 0.1)) - x.at).toFixed(5)}`);
    list.push(`file '${f.at(-1).file.replaceAll("\\", "/")}'`);
    const listFile = join(this.dir, "frames.txt");
    writeFileSync(listFile, list.join("\n"));
    const out = join(OUT, `${this.name}.mp4`);
    ff(["-f", "concat", "-safe", "0", "-i", listFile, "-vf", "fps=30,scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int", "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-g", "30", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", out]);
    const duration = this.end - t0;
    writeFileSync(
      join(OUT, `${this.name}.events.json`),
      JSON.stringify(
        { clip: this.name, duration: +duration.toFixed(3), frames: f.length, events: this.events.map(({ at, ...e }) => ({ t: +Math.max(0, at - t0).toFixed(3), ...e })), stills: this.stills, ...extra },
        null,
        2,
      ),
    );
    rmSync(this.dir, { recursive: true, force: true });
    console.log(`  saved ${this.name}: ${duration.toFixed(1)} s, ${f.length} frames (${(f.length / duration).toFixed(0)} per second on average)`);
  }
}
