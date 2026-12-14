"use client";

// Landing hero: a banded planet with a ring, pushing out of a haze curtain (vanilla three.js).
// The scene renders in a Web Worker on an OffscreenCanvas, so the main thread only forwards
// size, pointer, scroll and visibility. Without OffscreenCanvas it renders here; without WebGL
// a static SVG Saturn is shown. Loaded only by the landing page (SaturnStage), never on the server.
import { useEffect, useRef, useState } from "react";
import type { FromWorker, ToWorker } from "./saturn/messages";
import SaturnFallback from "./saturn/SaturnFallback";
import type { SaturnController, SceneOptions } from "./saturn/scene";

/** The same controller shape, backed by the worker. */
function workerController(worker: Worker): SaturnController {
  const send = (m: ToWorker) => worker.postMessage(m);
  return {
    resize: (width, height) => send({ type: "resize", width, height }),
    pointer: (x, y) => send({ type: "pointer", x, y }),
    scroll: (y) => send({ type: "scroll", y }),
    setRunning: (run) => send({ type: "running", run }),
    setReduced: (reduced) => send({ type: "reduced", reduced }),
    dispose: () => worker.terminate(),
  };
}

export default function SaturnHero() {
  // auto: worker when OffscreenCanvas exists; main: the worker failed, draw here; svg: no WebGL at all
  const [mode, setMode] = useState<"auto" | "main" | "svg">("auto");
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (mode === "svg" || !host) return;
    // A fresh canvas per mount: a canvas can be handed to a worker only once (StrictMode mounts twice in dev).
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "pointer-events-none absolute inset-0 h-full w-full opacity-0 transition-opacity duration-700";
    host.appendChild(canvas);

    const reducedMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const opts: SceneOptions = {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      dpr: window.devicePixelRatio || 1,
      lite: window.matchMedia("(max-width: 767px), (pointer: coarse)").matches,
      reduced: reducedMq.matches,
    };
    const show = () => {
      canvas.style.opacity = "1";
    };
    const fail = () => setMode("svg");
    const workerFailed = () => setMode("main"); // a fresh canvas on the main thread, then SVG if that fails too

    let ctl: SaturnController | null = null;
    let disposed = false;
    let inView = true;
    const sync = () => ctl?.setRunning(inView && document.visibilityState === "visible");

    // Start after the page has loaded and gone idle: the copy is the LCP, the scene fades in after it.
    const start = () => {
      if (disposed) return;
      if (mode === "auto" && typeof canvas.transferControlToOffscreen === "function" && typeof Worker !== "undefined") {
        const worker = new Worker(new URL("./saturn/saturn.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (e: MessageEvent<FromWorker>) => (e.data.type === "shown" ? show() : workerFailed());
        worker.onerror = workerFailed;
        const offscreen = canvas.transferControlToOffscreen();
        opts.width = canvas.clientWidth;
        opts.height = canvas.clientHeight;
        worker.postMessage({ type: "init", canvas: offscreen, opts } satisfies ToWorker, [offscreen]);
        ctl = workerController(worker);
        sync();
      } else {
        import("./saturn/scene")
          .then(({ createSaturnScene }) => {
            if (disposed) return;
            opts.width = canvas.clientWidth;
            opts.height = canvas.clientHeight;
            try {
              ctl = createSaturnScene(canvas, opts, show);
            } catch {
              fail();
              return;
            }
            sync();
          })
          .catch(fail);
      }
    };
    let idle = 0;
    let timer = 0;
    const schedule = () => {
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(start, { timeout: 700 });
      else timer = window.setTimeout(start, 150);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });

    const ro = new ResizeObserver(() => ctl?.resize(canvas.clientWidth, canvas.clientHeight));
    ro.observe(canvas);
    const io = new IntersectionObserver((entries) => {
      inView = entries.some((e) => e.isIntersecting);
      sync();
    });
    io.observe(canvas);
    const onPointer = (e: PointerEvent) =>
      ctl?.pointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    const onScroll = () => ctl?.scroll(window.scrollY);
    const onMotion = () => ctl?.setReduced(reducedMq.matches);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", sync);
    reducedMq.addEventListener("change", onMotion);

    return () => {
      disposed = true;
      window.removeEventListener("load", schedule);
      if (idle) window.cancelIdleCallback(idle);
      if (timer) window.clearTimeout(timer);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", sync);
      reducedMq.removeEventListener("change", onMotion);
      ctl?.dispose();
      canvas.remove();
    };
  }, [mode]);

  if (mode === "svg") return <SaturnFallback />;
  return <div ref={hostRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />;
}
