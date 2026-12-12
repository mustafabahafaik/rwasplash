import Link from "next/link";
import DeadCapitalSection from "@/components/DeadCapitalSection";
import NavTicker from "@/components/NavTicker";
import OnChainContracts from "@/components/OnChainContracts";
import SiteHeader from "@/components/SiteHeader";

const steps = [
  { t: "Sign in with Face ID", d: "A passkey wallet. No seed phrase, no XLM." },
  { t: "Deposit dollars", d: "Your USDC is put to work in tokenized US Treasuries." },
  { t: "Withdraw any time", d: "Small amounts instantly; larger ones on a dated queue." },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full min-w-0 max-w-4xl flex-col gap-10 px-4 py-16 sm:px-6">
      <SiteHeader />

      <header className="flex flex-col gap-4">
        <p className="text-xs uppercase tracking-widest text-neutral-500">Testnet prototype · not audited</p>
        <h1 className="text-4xl font-semibold leading-tight sm:text-5xl">
          Your digital dollars shouldn&apos;t sit idle.
        </h1>
        <p className="max-w-2xl text-lg text-neutral-400">
          A savings account backed by tokenized US Treasuries on Stellar, and a
          distribution layer that turns issued RWAs into capital that is actually used.
        </p>
        <NavTicker />
        <Link
          href="/app"
          className="mt-2 w-fit rounded-lg bg-neutral-100 px-5 py-2.5 font-medium text-neutral-900 hover:bg-white"
        >
          Start saving
        </Link>
      </header>

      <DeadCapitalSection />

      <section className="grid gap-4 sm:grid-cols-3">
        {steps.map((s, i) => (
          <div key={s.t} className="rounded-xl border border-neutral-800 p-5">
            <p className="text-sm text-neutral-500">{i + 1}</p>
            <p className="mt-2 font-medium">{s.t}</p>
            <p className="mt-1 text-sm text-neutral-400">{s.d}</p>
          </div>
        ))}
      </section>

      <OnChainContracts />

      <footer className="text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a limited sponsor
        campaign, not interest. Not available to US persons.
      </footer>
    </main>
  );
}
