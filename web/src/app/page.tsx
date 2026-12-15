import Link from "next/link";
import IntroLogo from "@/components/IntroLogo";
import Logo from "@/components/Logo";
import SaturnStage from "@/components/SaturnStage";
import ArrowRight from "@/components/ArrowRight";
import Sparkle, { OnLetter } from "@/components/Sparkle";
import ThemeToggle from "@/components/ThemeToggle";

const HOW_IT_WORKS = "https://github.com/mustafabahafaik/rwasplash#how-it-works";
// horizontal padding of the bar, the copy and the footer, relative to the viewport
const PAD_X = "px-[clamp(24px,5vw,96px)]";

export default function Home() {
  return (
    // exactly one screen, no scrolling on the landing
    <div className="relative isolate flex h-svh w-full flex-col overflow-hidden text-text">
      <div className="fixed inset-0 -z-20">
        <SaturnStage />
      </div>
      {/* keeps the copy readable over the scene: the background color from the bottom on phones, from the left on wide screens */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-[linear-gradient(to_top,rgb(var(--veil))_0%,rgb(var(--veil)/0.92)_36%,rgb(var(--veil)/0.35)_56%,transparent_70%)] wide:bg-[linear-gradient(to_right,rgb(var(--veil)/0.9)_0%,rgb(var(--veil)/0.7)_24%,rgb(var(--veil)/0.3)_38%,transparent_50%)]"
      />

      <header className={`flex w-full shrink-0 items-center justify-between gap-4 py-[clamp(16px,2.5svh,32px)] ${PAD_X}`}>
        <Link href="/" aria-label="RWASplash home" className="rounded-md">
          <Logo />
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Link
            href="/app"
            prefetch={false}
            className="rounded-[2px] bg-primary px-4 py-2 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hi"
          >
            Launch app
          </Link>
        </div>
      </header>

      <main className={`flex min-h-0 w-full flex-1 flex-col justify-end pb-4 wide:justify-center wide:pb-0 ${PAD_X}`}>
        <div>
          <h1 data-intro-in="0" className="text-[clamp(56px,8.5vw,152px)] leading-[0.95]">
            <span className="sr-only">Put idle Treasuries to work.</span>
            <span aria-hidden="true">
              <span className="wide:whitespace-nowrap">
                Put{" "}
                {/* the dot of the i is a small ✦ */}
                <OnLetter letter="ı">
                  <Sparkle
                    size="0.17em"
                    color="var(--pink-strong)"
                    className="absolute bottom-[calc(1ex+0.13em)] left-[0.02em] -translate-x-1/2 translate-y-1/2"
                  />
                </OnLetter>
                dle Treasuries
              </span>
              <br />
              <span className="whitespace-nowrap">
                to{" "}
                {/* "work": plain ink, a ✦ inside the o and a thin hand-drawn underline */}
                <span className="inline-grid">
                  <span className="self-baseline [grid-area:1/1]">
                    w
                    <OnLetter letter="o">
                      <Sparkle
                        size="0.15em"
                        color="var(--gold-text)"
                        className="absolute bottom-[0.5ex] left-0 -translate-x-1/2 translate-y-1/2"
                      />
                    </OnLetter>
                    rk
                  </span>
                  <span className="relative h-0 self-baseline [grid-area:1/1]">
                    <svg
                      viewBox="0 0 100 12"
                      preserveAspectRatio="none"
                      className="absolute top-[0.06em] -left-[0.04em] h-[0.09em] w-[calc(100%+0.1em)] overflow-visible"
                    >
                      <path
                        d="M1 7C14 4.5 27 8.5 41 6.5S71 3.5 84 5.5 96 7.5 99 4.5"
                        fill="none"
                        stroke="var(--pink-strong)"
                        strokeWidth="1"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                  </span>
                </span>
                .
              </span>
            </span>
          </h1>
          <p data-intro-in="0" className="mt-[clamp(12px,2svh,20px)] text-sm text-muted">
            Stellar testnet — test funds only
          </p>
          <p data-intro-in="1" className="mt-[clamp(16px,3svh,36px)] max-w-[46ch] text-[clamp(18px,1.35vw,20px)] leading-snug text-text">
            A NAV-priced savings vault for tokenized US T-bills. Sign in with a passkey: no wallet, no XLM.
          </p>
          <div data-intro-in="2" className="mt-[clamp(20px,4svh,44px)] flex flex-wrap items-center gap-x-8 gap-y-4">
            <Link
              href="/app"
              prefetch={false}
              className="rounded-[2px] bg-primary px-6 py-3 font-medium text-on-primary transition-colors hover:bg-primary-hi"
            >
              Launch app
            </Link>
            <a
              href={HOW_IT_WORKS}
              target="_blank"
              rel="noreferrer"
              className="group inline-flex items-center gap-2 font-medium text-text underline decoration-pink-strong decoration-1 underline-offset-[6px] transition-colors hover:decoration-text"
            >
              How it works
              <ArrowRight className="transition-transform group-hover:translate-x-1" />
            </a>
          </div>
        </div>
      </main>

      {/* opening intro: plays once per session over the already rendered page (aria-hidden) */}
      <IntroLogo />

      <footer className={`w-full shrink-0 pb-[clamp(16px,2.5svh,32px)] pt-3 text-xs text-muted ${PAD_X}`}>
        Testnet demo · no real funds · not audited
      </footer>
    </div>
  );
}
