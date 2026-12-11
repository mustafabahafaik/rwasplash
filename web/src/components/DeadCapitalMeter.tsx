import data from "@/data/dead-capital.json";

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Day 1: snapshot data. Later: live Horizon/RPC read with this file as the fallback. */
export default function DeadCapitalMeter() {
  return (
    <section className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 text-neutral-100">
      <p className="text-xs uppercase tracking-widest text-neutral-400">Dead capital meter</p>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        <div>
          <p className="text-4xl font-semibold">{usd(data.ustryOnStellarUsd)}</p>
          <p className="mt-1 text-sm text-neutral-400">tokenized US Treasuries (USTRY) issued on Stellar</p>
        </div>
        <div>
          <p className="text-4xl font-semibold text-amber-400">{usd(data.ustryInStellarDefiUsd)}</p>
          <p className="mt-1 text-sm text-neutral-400">of it at work in Stellar DeFi</p>
        </div>
      </div>
      <p className="mt-6 text-xs text-neutral-500">
        Snapshot {data.asOf} · {data.note} ·{" "}
        <a className="underline" href={data.sourceUrl} target="_blank" rel="noreferrer">
          {data.source}
        </a>
      </p>
    </section>
  );
}
