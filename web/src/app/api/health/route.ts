// GET /api/health: read-only status of the testnet demo, for a quick look or
// an uptime monitor. Sends nothing and shows no secrets: the four service
// accounts appear only as public addresses (derived server-side) and XLM
// balances. "ok" is false (and the status 503) when anything would break the
// demo: NAV older than 30 h, vault paused or exit-only, a service account
// under 100 XLM, a contract entry with under 7 days of TTL, or a failed read.
import { connection } from "next/server";
import { rpc, xdr } from "@stellar/stellar-sdk";
import { config, SCALE } from "@/lib/config";
import { etherfuseClient, modeTag, vaultClient, view } from "@/lib/contracts";
import { keypair, type SecretName } from "@/lib/server/demo";

const NAV_MAX_AGE_HOURS = 30;
const MIN_XLM = 100;
const MIN_TTL_DAYS = 7;
/** Testnet closes a ledger about every 5 s. */
const SECS_PER_LEDGER = 5;

const ACCOUNTS: [string, SecretName][] = [
  ["nav-updater", "NAV_UPDATER_SECRET"],
  ["usdc-issuer", "USDC_ISSUER_SECRET"],
  ["sponsor", "SPONSOR_SECRET"],
  ["deployer", "DEMO_ADMIN_SECRET"],
];

const usd = (v: bigint) => Math.round((Number(v) / SCALE) * 100) / 100;
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

async function xlmBalance(server: rpc.Server, name: string, envName: SecretName) {
  let address: string;
  try {
    address = keypair(envName).publicKey();
  } catch {
    return { name, address: null, xlm: null, error: `${envName} not configured` };
  }
  try {
    const entry = await server.getAccountEntry(address);
    return { name, address, xlm: round(Number(entry.balance) / SCALE) };
  } catch {
    return { name, address, xlm: null, error: "account not found or RPC failed" };
  }
}

/** Live-until ledgers of a contract's instance and, for WASM contracts, its code. */
async function ttl(server: rpc.Server, id: string, latest: number) {
  const days = (until?: number) => (until ? round(((until - latest) * SECS_PER_LEDGER) / 86_400, 1) : null);
  try {
    const inst = await server.getContractData(id, xdr.ScVal.scvLedgerKeyContractInstance(), rpc.Durability.Persistent);
    let codeLiveUntil: number | undefined;
    const val = inst.val.type === "contractData" ? inst.val.contractData.val : null;
    const exe = val?.type === "scvContractInstance" ? val.instance.executable : null;
    if (exe?.type === "contractExecutableWasm") {
      const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: exe.wasmHash }));
      codeLiveUntil = (await server.getLedgerEntries(key)).entries[0]?.liveUntilLedgerSeq;
    }
    return {
      instanceLiveUntilLedger: inst.liveUntilLedgerSeq ?? null,
      instanceDaysLeft: days(inst.liveUntilLedgerSeq),
      codeLiveUntilLedger: codeLiveUntil ?? null,
      codeDaysLeft: days(codeLiveUntil),
    };
  } catch {
    return { error: "could not read the contract instance" };
  }
}

export async function GET() {
  await connection(); // per request, never at build time
  const problems: string[] = [];
  const server = new rpc.Server(config.rpcUrl);

  try {
    const vault = await vaultClient();
    const ef = await etherfuseClient();
    const [nav, buffer, paused, reward, oracleNow, latest] = await Promise.all([
      view(vault.nav_info()),
      view(vault.buffer_info()),
      view(vault.paused()),
      view(vault.reward_info()),
      view(ef.now()),
      server.getLatestLedger(),
    ]);
    const [accounts, vaultTtl, mockTtl] = await Promise.all([
      Promise.all(ACCOUNTS.map(([name, env]) => xlmBalance(server, name, env))),
      ttl(server, config.contracts.vault, latest.sequence),
      ttl(server, config.contracts.etherfuse, latest.sequence),
    ]);

    const navAgeHours = round(Number(nav.now - nav.as_of) / 3600);
    const mode = modeTag(nav.mode);
    // The mock's now() is ledger time + the demo offset.
    const offsetSecs = Number(oracleNow) - Number(latest.closeTime);
    const campaignEndsInDays = reward.active ? round(Number(reward.end - nav.now) / 86_400) : null;

    if (navAgeHours > NAV_MAX_AGE_HOURS) problems.push(`NAV is ${navAgeHours} h old (limit ${NAV_MAX_AGE_HOURS} h)`);
    if (paused) problems.push("vault is paused");
    if (mode !== "Normal") problems.push(`vault mode is ${mode}`);
    for (const a of accounts) {
      if (a.xlm === null) problems.push(`${a.name}: ${a.error}`);
      else if (a.xlm < MIN_XLM) problems.push(`${a.name} has ${a.xlm} XLM (minimum ${MIN_XLM})`);
    }
    for (const [name, t] of [["vault", vaultTtl], ["mock_etherfuse", mockTtl]] as const) {
      if ("error" in t) problems.push(`${name}: ${t.error}`);
      else
        for (const d of [t.instanceDaysLeft, t.codeDaysLeft])
          if (d !== null && d < MIN_TTL_DAYS) problems.push(`${name} TTL has ${d} days left`);
    }

    const ok = problems.length === 0;
    return Response.json(
      {
        ok,
        problems,
        checkedAt: new Date().toISOString(),
        network: "testnet",
        contracts: { vault: config.contracts.vault, mockEtherfuse: config.contracts.etherfuse },
        nav: {
          value: Number(nav.nav) / SCALE,
          ageHours: navAgeHours,
          fresh: nav.fresh,
          oracleValue: Number(nav.oracle_nav) / SCALE,
        },
        mode,
        paused,
        buffer: { usdc: usd(buffer.buffer), target: usd(buffer.target) },
        instantExit: {
          remainingToday: usd(buffer.remaining_today),
          dailyCap: usd(buffer.daily_cap),
          perUserCap: usd(buffer.user_cap),
        },
        campaign: {
          active: reward.active,
          endsInDays: campaignEndsInDays,
          endsAt: reward.active ? new Date(Date.now() + Number(reward.end - nav.now) * 1000).toISOString() : null,
        },
        demoClock: { offsetSecs, offsetDays: round(offsetSecs / 86_400) },
        accounts,
        ttl: { latestLedger: latest.sequence, vault: vaultTtl, mockEtherfuse: mockTtl },
      },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("health failed:", e);
    return Response.json(
      { ok: false, problems: ["could not read the vault or the oracle from testnet RPC"], checkedAt: new Date().toISOString() },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
