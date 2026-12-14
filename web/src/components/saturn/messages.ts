import type { SceneOptions } from "./scene";

/** Main thread -> worker. */
export type ToWorker =
  | { type: "init"; canvas: OffscreenCanvas; opts: SceneOptions }
  | { type: "resize"; width: number; height: number }
  | { type: "pointer"; x: number; y: number }
  | { type: "scroll"; y: number }
  | { type: "running"; run: boolean }
  | { type: "reduced"; reduced: boolean };

/** Worker -> main thread. */
export type FromWorker = { type: "shown" } | { type: "failed" };
