import Link from "next/link";
import Logo from "@/components/Logo";
import SaturnStage from "@/components/SaturnStage";

const README = "https://github.com/mustafabahafaik/rwasplash#readme";
const HOW_IT_WORKS = "https://github.com/mustafabahafaik/rwasplash#how-it-works";

export default function Home() {
  return (
    <div className="relative isolate flex min-h-svh flex-1 flex-col overflow-hidden bg-ink text-text">
      <div className="absolute inset-0 -z-20">
        <SaturnStage />
      </div>
      {/* keeps the copy readable over the haze: ink from the left on desktop, from the bottom on mobile */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(to_top,var(--ink)_0%,rgb(14_11_20/0.92)_38%,rgb(14_11_20/0.35)_58%,transparent_72%)] md:bg-[linear-gradient(to_right,var(--ink)_0%,rgb(14_11_20/0.9)_30%,rgb(14_11_20/0.4)_48%,transparent_62%)]"
      />

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Link href="/" aria-label="RWASplash home" className="rounded-md">
          <Logo />
        </Link>
        <nav aria-label="Main" className="flex items-center gap-2 text-sm sm:gap-4">
          <a href={README} target="_blank" rel="noreferrer" className="rounded-md px-2 py-1 text-muted hover:text-text">
            Docs
          </a>
          <Link
            href="/app"
            prefetch={false}
            className="rounded-full bg-butter px-4 py-2 font-medium text-ink transition-colors hover:bg-butter-hi"
          >
            Launch app
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-end px-5 pb-6 pt-[46svh] sm:px-8 md:justify-center md:pb-10 md:pt-0">
        <div className="max-w-xl">
          <p className="text-xs uppercase tracking-[0.2em] text-pink">Built on Stellar · Testnet</p>
          <h1 className="mt-4 text-[clamp(2.9rem,8.5vw,5.75rem)] leading-[0.98] tracking-tight">
            Put idle Treasuries
            <br />
            to{" "}
            <em className="bg-[linear-gradient(100deg,var(--pink),var(--butter))] bg-clip-text pr-[0.08em] text-transparent">
              work
            </em>
            .
          </h1>
          <p className="mt-5 max-w-md text-base text-muted sm:text-lg">
            A NAV-priced savings vault for tokenized US T-bills. Sign in with a passkey: no wallet, no XLM.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/app"
              prefetch={false}
              className="rounded-full bg-butter px-6 py-3 font-medium text-ink transition-colors hover:bg-butter-hi"
            >
              Launch app
            </Link>
            <a
              href={HOW_IT_WORKS}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-pink/70 px-6 py-3 font-medium text-text transition-colors hover:border-pink hover:bg-pink/10"
            >
              How it works
            </a>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-6xl px-5 pb-5 text-xs text-muted sm:px-8">
        Testnet demo · no real funds · not audited
      </footer>
    </div>
  );
}
