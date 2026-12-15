// The intro timeline (Web Animations API). Loaded by IntroLogo only when the intro plays.
// Times in seconds. Total, from the first strip to the logo landing in the bar: about 3 s.

const P3_OUT = "cubic-bezier(0.215, 0.61, 0.355, 1)"; // power3.out
const P3_IN_OUT = "cubic-bezier(0.645, 0.045, 0.355, 1)"; // power3.inOut
const BACK_OUT = "cubic-bezier(0.34, 1.56, 0.64, 1)";

const T0 = 0.05; // first strip
const STEP = 0.12; // between letters
const STRIP = 0.1; // a strip rises before its letter unfolds
const OPEN = 0.45; // one letter unfolding
const TRACE = 0.25; // the ring trace drawn across a letter
const PLANET_AT = 1.35;
const PLANET = 0.3;
const RING_AT = 1.5;
const RING = 0.2;
const RING2_AT = 1.66;
const RING2 = 0.22;
const SPARKLE_AT = 1.84; // the ✦ by the "a" comes last, with a small glint
const SPARKLE = 0.34;
const HOLD_END = 2.3; // then a short pause with the whole logo
const FLY = 0.7;
const LOOP_GAP = 1; // /intro?loop=1: blank pause between rounds

export type IntroMode = "landing" | "once" | "loop";

const ease3 = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3;
const ms = (s: number) => s * 1000;

/** Plays the intro inside `root`. Returns a dispose function (cancels without touching the page). */
export function playIntro(root: HTMLElement, opts: { mode: IntroMode; onDone: () => void }): () => void {
  const html = document.documentElement;
  const group = root.querySelector<HTMLElement>("[data-intro-group]")!;
  const cam = root.querySelector<HTMLElement>("[data-intro-cam]")!;
  const bg = root.querySelector<HTMLElement>("[data-intro-bg]")!;
  const letters = Array.from(root.querySelectorAll<HTMLElement>("[data-letter]"));
  const mark = cam.querySelector<SVGElement>("svg")!;
  const anims: Animation[] = [];
  const content: Animation[] = [];
  const timers: number[] = [];
  let disposed = false;
  let done = false;

  const css = getComputedStyle(html);
  const text = css.getPropertyValue("--text").trim() || "#1b1622";
  const accents = [css.getPropertyValue("--gold-text").trim(), css.getPropertyValue("--pink-strong").trim()];

  const add = (el: Element, k: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(k, { fill: "both", ...o });
    anims.push(a);
    return a;
  };

  // Logo size: large, but at most ~70% of a phone's width (60% on wide screens) and a fifth of the height.
  const fit = () => {
    const vw = window.innerWidth;
    let fs = Math.min(150, window.innerHeight * 0.2);
    group.style.fontSize = `${fs}px`;
    const w = group.getBoundingClientRect().width;
    const max = vw * (vw < 768 ? 0.7 : 0.6);
    if (w > max) {
      fs *= max / w;
      group.style.fontSize = `${fs}px`;
    }
  };

  /** Lands the logo in the bar at once and shows the landing (end of the flight, or a skip). */
  const finish = () => {
    if (done) return;
    done = true;
    off();
    root.style.display = "none"; // hide first, so cancelled animations never flash
    for (const a of anims) a.cancel();
    for (const a of content) a.finish();
    html.removeAttribute("data-intro");
    opts.onDone();
  };
  const onKey = () => finish();
  const onPointer = () => finish();
  const off = () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
  };
  if (opts.mode === "landing") {
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
  }

  const run = () => {
    if (disposed || done) return;
    for (const a of anims.splice(0)) a.cancel();
    group.style.opacity = "";
    const g = group.getBoundingClientRect();
    const box = letters.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - g.left, w: r.width };
    });
    const W = g.width;

    letters.forEach((el, i) => {
      const s = T0 + i * STEP;
      const open = s + STRIP * 0.8;
      const strip = el.querySelector("[data-strip]")!;
      const card = el.querySelector("[data-card]")!;
      const paper = el.querySelector("[data-paper]")!;
      const glyph = el.querySelector("[data-glyph]")!;
      const trace = el.querySelector("[data-part=trace]")!;
      const d = STRIP + OPEN;
      // a: a thin colored strip rises, b: it stays as the hinge while the letter opens, then fades
      add(
        strip,
        [
          { offset: 0, transform: "scaleY(0)", opacity: 0 },
          { offset: STRIP / d, transform: "scaleY(1)", opacity: 1 },
          { offset: (STRIP + OPEN * 0.5) / d, transform: "scaleY(1)", opacity: 1 },
          { offset: 1, transform: "scaleY(1)", opacity: 0 },
        ],
        { delay: ms(s), duration: ms(d), easing: "linear" },
      );
      // b: unfolds from the left hinge (colored paper first, then the letter's face)
      add(
        card,
        [
          { offset: 0, transform: "perspective(800px) rotateY(-95deg) scaleX(0.15)", opacity: 0 },
          { offset: 0.06, opacity: 1 },
          { offset: 1, transform: "perspective(800px) rotateY(0deg) scaleX(1)", opacity: 1 },
        ],
        { delay: ms(open), duration: ms(OPEN), easing: P3_OUT },
      );
      add(paper, [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { delay: ms(open), duration: ms(OPEN) });
      add(
        glyph,
        [
          { color: "transparent" },
          { color: "transparent", offset: 0.3 },
          { color: accents[i % 2] || text, offset: 0.62 },
          { color: text },
        ],
        { delay: ms(open), duration: ms(OPEN) },
      );
      // c: the ring trace is drawn across the letter and stays
      add(trace, [{ strokeDashoffset: 1.02 }, { strokeDashoffset: 0 }], {
        delay: ms(open + OPEN - 0.05),
        duration: ms(TRACE),
        easing: "ease-out",
      });
    });

    // f: the planet, then its ring drawn around it (back half, then front half)
    add(mark.querySelector("[data-part=planet]")!, [{ transform: "scale(0)" }, { transform: "scale(1)" }], {
      delay: ms(PLANET_AT),
      duration: ms(PLANET),
      easing: BACK_OUT,
    });
    add(mark.querySelector("[data-part=ring]")!, [{ strokeDashoffset: 1.02 }, { strokeDashoffset: 0 }], {
      delay: ms(RING_AT),
      duration: ms(RING),
      easing: "ease-in",
    });
    mark.querySelectorAll("[data-part=ring2]").forEach((p) =>
      add(p, [{ strokeDashoffset: 1.02 }, { strokeDashoffset: 0 }], {
        delay: ms(RING2_AT),
        duration: ms(RING2),
        easing: "ease-out",
      }),
    );

    const sparkle = root.querySelector("[data-part=sparkle]");
    if (sparkle)
      add(
        sparkle,
        [
          { opacity: 0, transform: "scale(0) rotate(-90deg)", filter: "none" },
          { opacity: 1, transform: "scale(1.6) rotate(0deg)", filter: "drop-shadow(0 0 0.06em var(--pink))", offset: 0.5 },
          { opacity: 1, transform: "scale(1) rotate(0deg)", filter: "none" },
        ],
        { delay: ms(SPARKLE_AT), duration: ms(SPARKLE), easing: "ease-out" },
      );

    // e: the camera follows the growing word, so what is visible stays centered
    const visible = (t: number) => {
      let right = box[0].left + box[0].w * 0.15;
      box.forEach((b, i) => {
        const s = T0 + i * STEP;
        if (t < s) return;
        const p = ease3((t - s - STRIP * 0.8) / OPEN);
        right = Math.max(right, b.left + b.w * (0.15 + 0.85 * p));
      });
      const left = box[0].left * (1 - ease3((t - PLANET_AT) / PLANET));
      return (left + right) / 2;
    };
    const frames: Keyframe[] = [];
    let x = W / 2 - visible(0);
    let v = 0;
    const omega = 9; // critically damped follower: smooth, no overshoot
    const sub = 4;
    const n = Math.ceil(HOLD_END * 60);
    for (let f = 0; f <= n; f++) {
      const t = (f / n) * HOLD_END;
      frames.push({ offset: f / n, transform: `translateX(${f === n ? 0 : x.toFixed(2)}px)` });
      for (let k = 0; k < sub; k++) {
        const dt = HOLD_END / n / sub;
        const target = W / 2 - visible(t + (k * dt));
        v += (omega * omega * (target - x) - 2 * omega * v) * dt;
        x += v * dt;
      }
    }
    const camera = add(cam, frames, { duration: ms(HOLD_END), easing: "linear" });

    camera.finished
      .then(() => {
        if (disposed || done || still) return;
        if (opts.mode === "landing") fly();
        else if (opts.mode === "loop") {
          const out = add(group, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "ease-in" });
          out.finished.then(() => timers.push(window.setTimeout(run, ms(LOOP_GAP)))).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  };

  // 4: FLIP into the bar logo while the intro background fades; the Saturn intro and the copy start now
  const fly = () => {
    const target = document.querySelector<HTMLElement>("[data-logo-target]");
    if (!target) return finish();
    const from = group.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const s = to.width / from.width;
    group.style.transformOrigin = "0 0";
    html.setAttribute("data-intro", "fly"); // releases the Saturn scene (SaturnHero waits for this)
    const flight = add(
      group,
      [{ transform: "none" }, { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${s})` }],
      { duration: ms(FLY), easing: P3_IN_OUT, fill: "forwards" },
    );
    add(bg, [{ opacity: 1 }, { opacity: 0 }], { duration: ms(FLY), easing: "ease-in-out", fill: "forwards" });
    document.querySelectorAll<HTMLElement>("[data-intro-in]").forEach((el) => {
      const i = Number(el.dataset.introIn) || 0;
      content.push(
        el.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], {
          delay: 100 + i * 100,
          duration: 500,
          easing: P3_OUT,
          fill: "backwards",
        }),
      );
    });
    flight.finished.then(finish).catch(() => undefined);
  };

  // /intro with reduced motion: no animation, the finished logo only
  const still = opts.mode !== "landing" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // wait for the fonts (letters are measured), but never more than 800 ms
  const fonts = document.fonts?.ready ?? Promise.resolve();
  Promise.race([fonts, new Promise((r) => setTimeout(r, 800))]).then(() => {
    if (disposed || done) return;
    fit();
    run();
    if (still) for (const a of anims) a.finish();
  });

  return () => {
    disposed = true;
    off();
    for (const t of timers) window.clearTimeout(t);
    for (const a of anims) a.cancel();
    for (const a of content) a.cancel();
  };
}
