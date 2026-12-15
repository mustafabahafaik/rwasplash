// Static economics tables: the same numbers as docs/ECONOMICS.md, the README and
// CLAUDE.md "Economics". All are estimates under the stated assumptions, not a forecast.

type Row = [string, string, React.ReactNode?];

function Table({ title, head, rows }: { title: string; head: [string, string, string?]; rows: Row[] }) {
  const three = head.length === 3 && head[2] !== undefined;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-neutral-300">{title}</h3>
      <div className="overflow-x-auto card rounded-xl border border-neutral-800">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr className="border-b border-neutral-800">
              <th className="px-3 py-2 font-medium">{head[0]}</th>
              <th className="px-3 py-2 text-right font-medium">{head[1]}</th>
              {three && <th className="px-3 py-2 font-medium">{head[2]}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-900">
            {rows.map((r) => (
              <tr key={r[0]}>
                <td className="px-3 py-2 text-neutral-300">{r[0]}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-mono">{r[1]}</td>
                {three && <td className="px-3 py-2 text-neutral-500">{r[2] ?? ""}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Economics() {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-semibold">Economics</h2>
        <p className="mt-2 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">
          Assumes a 3.5% USTRY yield (
          <a className="underline" href="https://www.etherfuse.com/stablebonds" target="_blank" rel="noreferrer">
            Etherfuse stablebonds page
          </a>
          , ~3.5% on 2026-12-15); partnerships are unsigned. On-chain fees alone need more TVL than all USTRY on
          Stellar today; the business depends on distribution partnerships.
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <Table
          title="Split of the T-bill yield"
          head={["Goes to", "Share", "Notes"]}
          rows={[
            ["Savers", "90%", "via the share price"],
            ["Growth (reward reserve)", "5%", "funds savings campaigns"],
            ["Protocol (treasury)", "5%", "performance fee half"],
          ]}
        />
        <Table
          title="Saver's estimated return, not guaranteed"
          head={["Part", "Estimate", "Notes"]}
          rows={[
            ["From NAV, per year", "~2.9%", "after the fee and the 8% cash buffer"],
            ["Compared with holding USTRY directly", "~83%", "2.9% of 3.5%: the price of USDC exits and no issuer onboarding"],
            ["Campaign rewards", "separate", "sponsor-funded and time-limited, not part of the 2.9%"],
          ]}
        />
        <Table
          title="Protocol revenue"
          head={["Scenario", "Per year", "Notes"]}
          rows={[
            ["On-chain only", "~0.16% of TVL", "half of the performance fee; exit fee and buy spread stay with savers"],
            ["With partnerships", "~0.46-0.52% of TVL", "unsigned"],
          ]}
        />
        <Table
          title="Break-even TVL"
          head={["Scenario", "TVL", "Notes"]}
          rows={[
            ["On-chain only", "~$28-34M", "more than all USTRY on Stellar today (~$11.9M)"],
            ["With partnerships", "~$9-12M", "unsigned"],
          ]}
        />
      </div>
      <Table
        title="Sponsor offer to Etherfuse (90-day pilot)"
        head={["Term", "Value"]}
        rows={[
          ["Budget", "$5,000"],
          ["Duration", "90 days"],
          ["Unspent budget", "returned to the sponsor"],
        ]}
      />
      <p className="max-w-[80ch] text-sm text-neutral-400">
        $5,000 streamed over 90 days to all savers in proportion to balance × time (≈0.5¢ per $1 at $1M average TVL).
        Rewards vest over 90 days; withdrawing forfeits the unvested part, in proportion to the amount withdrawn. Not
        signed.
      </p>
    </section>
  );
}
