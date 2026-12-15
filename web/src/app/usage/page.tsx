import type { Metadata } from "next";
import BotCalculator from "@/components/BotCalculator";
import DeadCapitalSection from "@/components/DeadCapitalSection";
import Economics from "@/components/Economics";
import SiteHeader from "@/components/SiteHeader";
import UsageDashboard from "@/components/UsageDashboard";
import { PAGE_FRAME } from "@/lib/layout";

export const metadata: Metadata = {
  title: "Usage · RWASplash",
};

export default function UsagePage() {
  return (
    <main className={`${PAGE_FRAME} flex min-h-screen min-w-0 flex-col gap-12 py-8`}>
      <SiteHeader />

      <section className="flex flex-col gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Dead capital on Stellar</h1>
          <p className="mt-2 max-w-[70ch] text-neutral-400">
            Tokenized US Treasuries are issued on Stellar, but most of them sit idle in plain accounts. RWASplash
            turns them into savings and gives outsiders a way to use them.
          </p>
        </div>
        <DeadCapitalSection />
      </section>

      <UsageDashboard />

      <Economics />

      <BotCalculator />

      <footer className="mt-auto text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a limited sponsor campaign, not interest. Not
        available to US persons.
      </footer>
    </main>
  );
}
