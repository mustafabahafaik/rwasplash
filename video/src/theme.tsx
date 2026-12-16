import { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

export const C = {
  ink: "#1B1622",
  cream: "#FAF7F2",
  pink: "#F1A6D6",
  pinkStrong: "#B8367F",
  butter: "#FCEEA8",
  gold: "#C9A227",
  lavender: "#B9B4E6",
  muted: "#6E6779",
  red: "#C4232C",
  redSoft: "#FF6B72",
  ok: "#12895D",
};
export const F = { display: "Italiana", sans: "General Sans", mono: "JetBrains Mono" };

const FACES: [string, string, string][] = [
  [F.display, "italiana.woff2", "400"],
  [F.sans, "gs-400.woff2", "400"],
  [F.sans, "gs-500.woff2", "500"],
  [F.mono, "jb-500.woff2", "500"],
];
let loading: Promise<unknown> | null = null;
/** Holds the render until every font is there. */
export const useFonts = () => {
  const [handle] = useState(() => delayRender("fonts"));
  useEffect(() => {
    loading ??= Promise.all(
      FACES.map(async ([family, file, weight]) => {
        const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)})`, { weight });
        document.fonts.add(await face.load());
      }),
    );
    loading.then(() => continueRender(handle));
  }, [handle]);
};

export const PAPER = `radial-gradient(ellipse 70% 60% at 100% 0%, rgb(252 238 168 / 0.35), transparent 70%), radial-gradient(ellipse 60% 55% at 0% 100%, rgb(241 166 214 / 0.26), transparent 70%), ${C.cream}`;
export const NIGHT = `radial-gradient(ellipse 70% 60% at 85% 0%, rgb(241 166 214 / 0.14), transparent 70%), radial-gradient(ellipse 60% 60% at 0% 100%, rgb(185 180 230 / 0.12), transparent 70%), ${C.ink}`;
