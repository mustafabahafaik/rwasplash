// Runs the Saturn scene on an OffscreenCanvas, off the main thread.
import type { FromWorker, ToWorker } from "./messages";
import { createSaturnScene, type SaturnController } from "./scene";

const post = (m: FromWorker) => self.postMessage(m);
let scene: SaturnController | null = null;

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "init") {
    try {
      m.canvas.addEventListener("webglcontextlost", (ev) => {
        ev.preventDefault();
        post({ type: "failed" });
      });
      scene = createSaturnScene(m.canvas, m.opts, () => post({ type: "shown" }));
    } catch {
      post({ type: "failed" });
    }
    return;
  }
  if (!scene) return;
  if (m.type === "resize") scene.resize(m.width, m.height);
  else if (m.type === "pointer") scene.pointer(m.x, m.y, m.active);
  else if (m.type === "scroll") scene.scroll(m.y);
  else if (m.type === "running") scene.setRunning(m.run);
  else if (m.type === "reduced") scene.setReduced(m.reduced);
  else if (m.type === "theme") scene.setTheme(m.theme);
};
