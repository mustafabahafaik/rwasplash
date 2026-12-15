import Link from "next/link";
import IntroLogo from "@/components/IntroLogo";
import Logo from "@/components/Logo";
import SaturnStage from "@/components/SaturnStage";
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
            className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary shadow-soft transition-colors hover:bg-primary-hi"
          >
            Launch app
          </Link>
        </div>
      </header>

      <main className={`flex min-h-0 w-full flex-1 flex-col justify-end pb-4 wide:justify-center wide:pb-0 ${PAD_X}`}>
        <div>
          <p data-intro-in="0" className="text-xs uppercase tracking-[0.2em] text-pink-strong">Built on Stellar · Testnet</p>
          <h1 data-intro-in="0" className="mt-[clamp(12px,2svh,24px)] text-[clamp(48px,min(7vw,13svh),128px)] leading-[0.98] tracking-tight">
            <span className="whitespace-nowrap">Put idle Treasuries</span>
            <br />
            <span className="whitespace-nowrap">
              to{" "}
              <em className="bg-[linear-gradient(100deg,var(--work-from),var(--work-to))] bg-clip-text pr-[0.08em] text-transparent">
                work
              </em>
              .
            </span>
          </h1>
          <p data-intro-in="1" className="mt-[clamp(16px,2.5svh,32px)] max-w-[min(30rem,100%)] text-base text-muted wide:max-w-[clamp(26rem,30vw,36rem)] wide:text-[clamp(1.05rem,1.15vw,1.35rem)]">
            A NAV-priced savings vault for tokenized US T-bills. Sign in with a passkey: no wallet, no XLM.
          </p>
          <div data-intro-in="2" className="mt-[clamp(20px,4svh,44px)] flex flex-wrap gap-3">
            <Link
              href="/app"
              prefetch={false}
              className="rounded-full bg-primary px-6 py-3 font-medium text-on-primary shadow-soft transition-colors hover:bg-primary-hi"
            >
              Launch app
            </Link>
            <a
              href={HOW_IT_WORKS}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-pink bg-secondary px-6 py-3 font-medium text-text shadow-soft transition-colors hover:bg-pink/10"
            >
              How it works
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
