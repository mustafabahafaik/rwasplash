import type { Metadata } from "next";
import FilmStage from "./FilmStage";

// Only for recording the demo video (video/capture): the landing's Saturn and membrane without copy or
// buttons, on a fixed 12 s timeline. /film plays it once, /film?t=7.5 shows that second as a still.
// Nothing links here. Not for search engines.
export const metadata: Metadata = {
  title: "RWASplash film",
  robots: { index: false, follow: false },
};

export default function FilmPage() {
  return <FilmStage />;
}
