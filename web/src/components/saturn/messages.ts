import type { SceneOptions, Theme } from "./scene";

/** Main thread -> worker. */
export type ToWorker =
  | { type: "init"; canvas: OffscreenCanvas; opts: SceneOptions }
  | { type: "resize"; width: number; height: number }
  | { type: "pointer"; x: number; y: number; active: boolean }
  | { type: "scroll"; y: number }
  | { type: "running"; run: boolean }
  | { type: "reduced"; reduced: boolean }
  | { type: "theme"; theme: Theme };

/** Worker -> main thread. */
export type FromWorker = { type: "shown" } | { type: "failed" };
