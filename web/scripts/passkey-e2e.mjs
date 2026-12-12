// End-to-end check of the passkey path against a running dev server
// (default http://localhost:3000), with a SOFTWARE P-256 WebAuthn authenticator
// standing in for Windows Hello / Touch ID. Everything else is real: Smart
// Account Kit, our /api/relay (OpenZeppelin Channels pays every fee), our
// /api/test-usdc faucet and the testnet vault.
//
//   cd web; node scripts/passkey-e2e.mjs [baseUrl] [--all]
//
// Steps: create passkey + deploy smart account -> get test USDC -> deposit
// 100 USDC -> instant withdraw 10 USDC (with --all also queue request, process,
// claim, claim_rewards, release). Prints PASS/FAIL and explorer links.
// Waits 21 s between sponsored calls (the relay allows one per account per 20 s).
import { readFileSync } from "node:fs";
import { contract, rpc } from "@stellar/stellar-sdk";
import { SmartAccountKit, MemoryStorage } from "smart-account-kit";

const BASE = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:3000";
const ORIGIN = new URL(BASE).origin;
const RP_ID = new URL(BASE).hostname;
const EXPLORER = "https://stellar.expert/explorer/testnet";
const UNIT = 10_000_000n;

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*(NEXT_PUBLIC_[A-Z_]+)\s*=\s*(.*)$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim()]),
);
const RPC_URL = env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015";
const VAULT = env.NEXT_PUBLIC_VAULT_ID;

// ---------------------------------------------------------------- software authenticator
const subtle = globalThis.crypto.subtle;
const b64url = (b) => Buffer.from(b).toString("base64url");
const sha256 = async (b) => new Uint8Array(await subtle.digest("SHA-256", b));
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, (o += p.length) - p.length);
  return out;
};
/** WebCrypto gives r||s; WebAuthn signatures are DER. */
function der(raw) {
  const int = (b) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    b = b.slice(i);
    if (b[0] & 0x80) b = concat(new Uint8Array([0]), b);
    return concat(new Uint8Array([0x02, b.length]), b);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const credId = b64url(crypto.getRandomValues(new Uint8Array(16)));
let counter = 0;

const webAuthn = {
  async startRegistration({ optionsJSON }) {
    const clientData = new TextEncoder().encode(
      JSON.stringify({ type: "webauthn.create", challenge: optionsJSON.challenge, origin: ORIGIN, crossOrigin: false }),
    );
    return {
      id: credId,
      rawId: credId,
      type: "public-key",
      authenticatorAttachment: "platform",
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientData),
        attestationObject: "",
        publicKey: b64url(new Uint8Array(await subtle.exportKey("spki", keys.publicKey))),
        publicKeyAlgorithm: -7,
        transports: ["internal"],
      },
    };
  },
  async startAuthentication({ optionsJSON }) {
    const rpHash = await sha256(new TextEncoder().encode(optionsJSON.rpId ?? RP_ID));
    counter++;
    const authData = concat(rpHash, new Uint8Array([0x05]), new Uint8Array([0, 0, 0, counter]));
    const clientData = new TextEncoder().encode(
      JSON.stringify({ type: "webauthn.get", challenge: optionsJSON.challenge, origin: ORIGIN, crossOrigin: false }),
    );
    const sig = new Uint8Array(
      await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, concat(authData, await sha256(clientData))),
    );
    return {
      id: credId,
      rawId: credId,
      type: "public-key",
      clientExtensionResults: {},
      response: { authenticatorData: b64url(authData), clientDataJSON: b64url(clientData), signature: b64url(der(sig)) },
    };
  },
};

// ---------------------------------------------------------------- run
const results = [];
const step = (name, pass, detail) => {
  console.log(`${pass ? "PASS" : "FAIL"}  ${name.padEnd(26)} ${detail}`);
  results.push(pass);
  if (!pass) {
    console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
    process.exit(1);
  }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = new rpc.Server(RPC_URL);

const kit = new SmartAccountKit({
  rpcUrl: RPC_URL,
  networkPassphrase: PASSPHRASE,
  accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
  webauthnVerifierAddress: "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F",
  relayerUrl: `${ORIGIN}/api/relay`,
  storage: new MemoryStorage(),
  rpId: RP_ID,
  rpName: "RWASplash (testnet)",
  allowedOrigins: [ORIGIN],
  webAuthn,
});
const started = Date.now();

// 1. passkey + smart account, deployed through /api/relay
const created = await kit.createWallet("RWASplash", "e2e software passkey", { autoSubmit: true });
const address = created.contractId;
step(
  "create passkey + deploy",
  !!created.submitResult?.success,
  created.submitResult?.success
    ? `${address}  ${EXPLORER}/tx/${created.submitResult.hash}`
    : String(created.submitResult?.error?.message ?? "no submit result"),
);

// 2. faucet: a C address gets USDC straight away (no trustline, no XLM)
const f = await fetch(`${ORIGIN}/api/test-usdc`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ address }),
}).then((r) => r.json());
step("get test USDC", f.status === "minted", f.status === "minted" ? `${f.amount} USDC  ${EXPLORER}/tx/${f.hash}` : JSON.stringify(f));

const vault = await contract.Client.from({ contractId: VAULT, networkPassphrase: PASSPHRASE, rpcUrl: RPC_URL });
const sharesOf = async () => (await vault.balance({ account: address })).result;

// 3. deposit 100 USDC, signed with the passkey, fee paid by Channels
await wait(21_000);
const dep = await kit.signAndSubmit(await vault.deposit({ user: address, usdc_amount: 100n * UNIT, min_shares: 0n }));
const shares = await sharesOf();
step("deposit 100 USDC", dep.success && shares > 0n, dep.success ? `${shares} spUSD units  ${EXPLORER}/tx/${dep.hash}` : dep.error.message);

// 4. instant withdraw 10 USDC (exits are sponsored too)
await wait(21_000);
const ten = (await vault.preview_deposit({ usdc: 10n * UNIT })).result;
const wd = await kit.signAndSubmit(await vault.withdraw_instant({ user: address, shares: ten, min_out: 0n }));
let out = "";
if (wd.success) {
  const tx = await server.getTransaction(wd.hash);
  out = tx.returnValue ? `${Number(vault.spec.funcResToNative("withdraw_instant", tx.returnValue)) / 1e7} USDC out` : "";
}
step("instant withdraw 10 USDC", wd.success, wd.success ? `${out}  ${EXPLORER}/tx/${wd.hash}` : wd.error.message);

// 5-9 (with --all): the other exits and reward calls, all fee-sponsored.
if (process.argv.includes("--all")) {
  const ret = async (hash, fn) => {
    const tx = await server.getTransaction(hash);
    return tx.returnValue ? vault.spec.funcResToNative(fn, tx.returnValue) : undefined;
  };
  const sponsored = async (name, fn, args) => {
    await wait(21_000);
    const r = await kit.signAndSubmit(await vault[fn](args));
    const value = r.success ? await ret(r.hash, fn) : undefined;
    step(name, r.success, r.success ? `returned ${value}  ${EXPLORER}/tx/${r.hash}` : r.error.message);
    return value;
  };
  const five = (await vault.preview_deposit({ usdc: 5n * UNIT })).result;
  const id = await sponsored("queue request 5 USDC", "request_withdraw", { user: address, shares: five });
  await sponsored("process queue", "process_queue", { max_items: 10 });
  await sponsored("queue claim", "claim", { id });
  await sponsored("claim rewards", "claim_rewards", { user: address });
  await sponsored("release vested", "release", { user: address });
}

console.log(`\n${results.filter(Boolean).length}/${results.length} passed in ${Math.round((Date.now() - started) / 1000)} s`);
console.log(`smart account: ${EXPLORER}/contract/${address}`);
