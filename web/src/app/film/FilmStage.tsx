"use client";

import { useEffect, useRef } from "react";
import { FILM_SECONDS, type FilmScene } from "./filmScene";

type FilmHandle = { seconds: number; seek: (t: number) => void };

export default function FilmStage() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let film: FilmScene | null = null;
    let disposed = false;
    let handle = 0;
    const param = new URLSearchParams(window.location.search).get("t");
    const fixed = param === null || param === "" ? NaN : Number(param);

    import("./filmScene")
      .then(({ createFilmScene }) => createFilmScene(canvas))
      .then((f) => {
        if (disposed) return f.dispose();
        film = f;
        const size = () => f.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
        size();
        let t = Number.isFinite(fixed) ? fixed : 0;
        f.draw(t);
        window.onresize = () => {
          size();
          f.draw(t);
        };
        // the recorder steps through the film frame by frame: the first seek stops the clock
        const api: FilmHandle = {
          seconds: FILM_SECONDS,
          seek: (s) => {
            cancelAnimationFrame(handle);
            t = s;
            f.draw(t);
          },
        };
        (window as Window & { __film?: FilmHandle }).__film = api;
        if (Number.isFinite(fixed)) return;
        const start = performance.now();
        const frame = (now: number) => {
          t = Math.max(0, (now - start) / 1000);
          f.draw(t);
          if (t < FILM_SECONDS) handle = requestAnimationFrame(frame);
        };
        handle = requestAnimationFrame(frame);
      })
      .catch(() => undefined); // no WebGL: the plain page background stays

    return () => {
      disposed = true;
      cancelAnimationFrame(handle);
      window.onresize = null;
      delete (window as Window & { __film?: FilmHandle }).__film;
      film?.dispose();
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="fixed inset-0 h-full w-full" />;
}
