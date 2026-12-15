"use client";

// Opening intro: "RWASplash" unfolds letter by letter from colored paper strips, the planet mark draws itself,
// then the whole logo flies into the top bar while the landing (already rendered underneath) fades in.
// The markup renders on the server but stays hidden unless the head script set html[data-intro]
// (first landing visit of the session, motion allowed), so the page never flashes. The animation code
// (Web Animations API, no library) is loaded only when the intro plays. aria-hidden: screen readers get the landing.
import { useEffect, useRef, useState } from "react";
import { LOGO_LETTERS, LogoMark, LogoWord } from "./Logo";

const PAPER = [
  "linear-gradient(90deg,#e6d276,#fceea8 40%,#fff8d8)", // butter
  "linear-gradient(90deg,#d983b9,#f1a6d6 40%,#fbd4ea)", // pink
];
const PAPER_SHADOW = "0.02em 0.05em 0.12em rgb(27 22 34 / 0.2)";

let mounted = 0; // StrictMode mounts twice in dev: only drop the intro state when no instance is left

export default function IntroLogo({ demo }: { demo?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const html = document.documentElement;
    const state = html.getAttribute("data-intro");
    if (!demo && state !== "1" && state !== "play") {
      Promise.resolve().then(() => setGone(true)); // not playing this visit: drop the hidden markup
      return;
    }
    mounted++;
    if (!demo) html.setAttribute("data-intro", "play"); // claimed: the head script's failsafe leaves it alone
    let stop: (() => void) | undefined;
    let cancelled = false;
    const mode = demo ? (new URLSearchParams(window.location.search).get("loop") === "1" ? "loop" : "once") : "landing";
    import("./intro/play")
      .then(({ playIntro }) => {
        if (!cancelled) stop = playIntro(root, { mode, onDone: () => setGone(true) });
      })
      .catch(() => {
        if (!cancelled && !demo) {
          html.removeAttribute("data-intro");
          setGone(true);
        }
      });
    return () => {
      cancelled = true;
      stop?.();
      mounted--;
      window.setTimeout(() => {
        if (!mounted && html.getAttribute("data-intro") === "play") html.removeAttribute("data-intro");
      }, 0);
    };
  }, [demo]);

  if (gone) return null;
  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-demo={demo ? "" : undefined}
      className="intro-root fixed inset-0 z-[100] items-center justify-center overflow-hidden"
    >
      <div data-intro-bg="" className="intro-bg absolute inset-0" />
      <div data-intro-group="" className="relative text-[min(11vw,140px)] leading-none text-text">
        <span data-intro-cam="" className="inline-flex items-center gap-[0.3636em] font-display">
          <LogoMark size="1.2727em" id="intro-mark" />
          <LogoWord
            letterExtra={(i) => (
              <>
                <span
                  data-strip=""
                  className="absolute top-0 left-0 h-full w-[15%] origin-bottom rounded-[0.02em]"
                  style={{ background: PAPER[i % 2], boxShadow: PAPER_SHADOW }}
                />
                <span data-card="" className="relative inline-block">
                  <span
                    data-paper=""
                    className="absolute inset-y-0 -left-[0.02em] -right-[0.04em] rounded-[0.03em]"
                    style={{ background: PAPER[i % 2], boxShadow: PAPER_SHADOW }}
                  />
                  <span data-glyph="" className="relative">
                    {LOGO_LETTERS[i].ch}
                  </span>
                </span>
              </>
            )}
          />
        </span>
      </div>
    </div>
  );
}
