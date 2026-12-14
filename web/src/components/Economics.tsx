// Static economics tables (numbers from CLAUDE.md "Economics"). All are
// estimates under the stated assumptions, not a forecast.

type Row = [string, string, string?];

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
        <p className="mt-2 rounded-lg border border-amber-900 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
          Assumes 3.5% USTRY net yield; partnerships are unsigned.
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
          title="Saver net yield (estimate)"
          head={["Case", "APY", "Notes"]}
          rows={[
            ["Base", "~2.9%", "after fees and the 8% cash buffer"],
            ["Held 90+ days, sponsor campaign", "~3.4%", "campaign rewards on top"],
            ["Assumed USTRY net yield", "3.5%", "Dec 2026 rate not verified; 2025 3-month T-bill avg 4.21%"],
          ]}
        />
        <Table
          title="Protocol revenue"
          head={["Scenario", "Per year", "Notes"]}
          rows={[
            ["On-chain only", "~19-23 bps of TVL", "performance fee, exit fees, buy_ustry spread"],
            ["With partnerships", "~46-52 bps of TVL", "unsigned"],
          ]}
        />
        <Table
          title="Break-even TVL"
          head={["Scenario", "TVL", "Notes"]}
          rows={[
            ["On-chain only", "~$24M", ""],
            ["With partnerships", "~$7-10M", "unsigned"],
          ]}
        />
      </div>
      <Table
        title="Sponsor offer to Etherfuse (90-day pilot)"
        head={["Term", "Value"]}
        rows={[
          ["Duration", "90 days"],
          ["Budget", "$5,000 cap, held in escrow"],
          ["Pays", "0.5 cents per $1 of USTRY held 90+ days"],
          ["Unspent budget", "returned to the sponsor"],
        ]}
      />
    </section>
  );
}
