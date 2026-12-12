import type { DeadCapital } from "@/lib/deadCapitalTypes";

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const units = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 0 });

/** Issued USTRY on Stellar vs. the part at work in Stellar DeFi. Live or snapshot (the badge says which). */
export default function DeadCapitalMeter({ data, loading = false }: { data: DeadCapital; loading?: boolean }) {
  const live = data.source === "live";
  const share = data.issuedUsd > 0 ? (data.defiUsd / data.issuedUsd) * 100 : 0;
  return (
    <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 text-neutral-100">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs uppercase tracking-widest text-neutral-400">Dead capital meter</p>
        <span
          className={`rounded-full border px-2 py-0.5 text-xs ${
            loading
              ? "border-neutral-700 text-neutral-400"
              : live
                ? "border-emerald-800 text-emerald-300"
                : "border-amber-800 text-amber-300"
          }`}
        >
          {loading ? "loading live data…" : live ? "live · Stellar mainnet" : "snapshot"}
        </span>
      </div>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <div>
          <p className="text-4xl font-semibold">{usd(data.issuedUsd)}</p>
          <p className="mt-1 text-sm text-neutral-400">tokenized US Treasuries (USTRY) issued on Stellar</p>
          {data.units && <p className="mt-1 text-xs text-neutral-600">{units(data.units.supply)} USTRY</p>}
        </div>
        <div>
          <p className="text-4xl font-semibold text-amber-400">{usd(data.defiUsd)}</p>
          <p className="mt-1 text-sm text-neutral-400">
            of it at work in Stellar DeFi{data.issuedUsd > 0 ? ` (${share.toFixed(1)}%)` : ""}
          </p>
          {data.units && (
            <p className="mt-1 text-xs text-neutral-600">
              {units(data.units.contracts)} USTRY in Soroban contracts + {units(data.units.pools)} in AMM pools
            </p>
          )}
        </div>
      </div>
      <p className="mt-6 text-xs text-neutral-500">
        {live
          ? `Read ${new Date(data.asOf).toLocaleString("en-US", { timeZone: "UTC" })} UTC, refreshed every 10 min · USTRY at ~$${data.priceUsd?.toFixed(2)}`
          : `Snapshot ${data.asOf}`}{" "}
        · {data.note} ·{" "}
        <a className="underline" href={data.sourceUrl} target="_blank" rel="noreferrer">
          {data.sourceLabel}
        </a>
      </p>
    </section>
  );
}
