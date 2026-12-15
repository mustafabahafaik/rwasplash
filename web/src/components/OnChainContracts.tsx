import { config } from "@/lib/config";

const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-6)}`;

/** The deployed testnet contracts, each linked to stellar.expert. Ids come from NEXT_PUBLIC_* config. */
export default function OnChainContracts() {
  const c = config.contracts;
  const rows = [
    { name: "Vault", note: "deposits, NAV guards, instant exits, queue, rewards", id: c.vault },
    { name: "MockEtherfuse", note: "testnet stand-in for the issuer: NAV oracle, subscribe/redeem, demo clock", id: c.etherfuse },
    { name: "USDC (SAC)", note: "mock USDC, Stellar Asset Contract", id: c.usdc },
    { name: "USTRY (SAC)", note: "mock tokenized T-bills, Stellar Asset Contract", id: c.ustry },
    { name: "spUSD share token", note: "SEP-41 token built into the vault contract", id: c.vault },
  ].filter((r) => r.id);

  if (rows.length === 0) return null;

  return (
    <section className="@container flex flex-col gap-3" aria-labelledby="contracts-heading">
      <h2 id="contracts-heading" className="font-medium">
        On-chain contracts (Stellar Testnet)
      </h2>
      <ul className="flex flex-col divide-y divide-neutral-900 card rounded-xl border border-neutral-800 text-sm">
        {rows.map((r) => (
          <li key={r.name} className="flex flex-col gap-1 px-4 py-3 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-4">
            <div className="min-w-0">
              <p className="font-medium">{r.name}</p>
              <p className="text-xs text-neutral-500">{r.note}</p>
            </div>
            <a
              href={`${config.explorer}/contract/${r.id}`}
              target="_blank"
              rel="noreferrer"
              title={r.id}
              className="shrink-0 font-mono text-xs text-neutral-300 underline decoration-neutral-600 hover:text-text"
            >
              {short(r.id)} ↗
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
