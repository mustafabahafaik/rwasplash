// POST /api/relay { func, auth } : fee-sponsored submission for passkey smart
// accounts. The Smart Account Kit posts the signed host function and auth
// entries here (its relayerUrl); we forward them to OpenZeppelin Relayer
// Channels (testnet), whose channel accounts pay the fee. The user needs no XLM,
// for deposits AND exits.
//
// CHANNELS_API_KEY is server-only. Fail closed: only two kinds of call are
// sponsored, everything else gets 403:
//   1. a call to OUR vault contract, with address-credential auth from smart
//      accounts (C addresses) only, each rooted in that same vault call;
//   2. a smart-account deployment (createContractV2) of the approved account
//      WASM, with at most one address-credential deploy auth entry.
// Source-account credentials are always refused: they would make the relayer's
// own channel account authorize something.
// Rate limit (lib/server/rateLimit, 20 s): one deployment at a time for all
// visitors, one vault call per smart account.
import { connection } from "next/server";
import { Address, xdr } from "@stellar/stellar-sdk";
import { ChannelsClient, PluginClientError } from "@openzeppelin/relayer-plugin-channels/dist/client";
import { config } from "@/lib/config";
import { ACCOUNT_WASM_HASH } from "@/lib/passkeyConfig";
import { cooldown, takeSlot, RATE_LIMIT_MESSAGE } from "@/lib/server/rateLimit";

const CHANNELS_URL = "https://channels.openzeppelin.com/testnet";
const MAX_AUTH = 4;

type Fail = { status: number; code: string; error: string };
const fail = (status: number, code: string, error: string): Fail => ({ status, code, error });
const reply = (f: Fail, headers?: Record<string, string>) =>
  Response.json({ success: false, code: f.code, error: f.error }, { status: f.status, headers });

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

/** The C/G address an auth entry authorizes for, or a Fail for source-account / unknown credentials. */
function credentialAddress(entry: xdr.SorobanAuthorizationEntry): string | Fail {
  const c = entry.credentials;
  if (c.type === "sorobanCredentialsAddress") return Address.fromScAddress(c.address.address).toString();
  if (c.type === "sorobanCredentialsAddressV2") return Address.fromScAddress(c.addressV2.address).toString();
  return fail(403, "UNAUTHORIZED", "Only address credentials are sponsored.");
}

/** Checks the request; returns the rate-limit key on success. */
function validate(func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[]): string | Fail {
  if (auth.length > MAX_AUTH) return fail(403, "UNAUTHORIZED", "Too many auth entries.");

  if (func.type === "hostFunctionTypeInvokeContract") {
    const target = Address.fromScAddress(func.invokeContract.contractAddress).toString();
    if (target !== config.contracts.vault) return fail(403, "UNAUTHORIZED", "Only calls to the RWASplash vault are sponsored.");
    let key = "relay:anon"; // permissionless calls (process_queue) carry no auth
    for (const entry of auth) {
      const who = credentialAddress(entry);
      if (typeof who !== "string") return who;
      if (!who.startsWith("C")) return fail(403, "UNAUTHORIZED", "Only smart accounts (C addresses) are sponsored.");
      const root = entry.rootInvocation.function;
      if (
        root.type !== "sorobanAuthorizedFunctionTypeContractFn" ||
        Address.fromScAddress(root.contractFn.contractAddress).toString() !== config.contracts.vault ||
        String(root.contractFn.functionName) !== String(func.invokeContract.functionName)
      ) {
        return fail(403, "UNAUTHORIZED", "Auth entries must authorize this vault call.");
      }
      key = `relay:${who}`;
    }
    return key;
  }

  if (func.type === "hostFunctionTypeCreateContractV2") {
    const exe = func.createContractV2.executable;
    if (exe.type !== "contractExecutableWasm" || toHex(exe.wasmHash.value) !== ACCOUNT_WASM_HASH) {
      return fail(403, "UNAUTHORIZED", "Only RWASplash smart-account deployments are sponsored.");
    }
    if (auth.length > 1) return fail(403, "UNAUTHORIZED", "A deployment takes one auth entry.");
    for (const entry of auth) {
      const who = credentialAddress(entry);
      if (typeof who !== "string") return who;
      if (entry.rootInvocation.function.type !== "sorobanAuthorizedFunctionTypeCreateContractV2HostFn") {
        return fail(403, "UNAUTHORIZED", "The deploy auth entry must authorize the deployment.");
      }
    }
    return "relay:deploy";
  }

  return fail(403, "UNAUTHORIZED", "This host function is not sponsored.");
}

export async function POST(request: Request) {
  await connection();
  const apiKey = process.env.CHANNELS_API_KEY?.trim();
  if (!apiKey) return reply(fail(500, "NOT_CONFIGURED", "Fee sponsoring is not configured (CHANNELS_API_KEY)."));
  if (!config.contracts.vault) return reply(fail(500, "NOT_CONFIGURED", "NEXT_PUBLIC_VAULT_ID is missing."));

  let body: { func?: unknown; auth?: unknown; xdr?: unknown };
  try {
    body = await request.json();
  } catch {
    return reply(fail(400, "INVALID_PARAMS", "Body must be JSON: { func, auth }"));
  }
  if (body.xdr !== undefined) return reply(fail(403, "UNAUTHORIZED", "Signed envelopes are not sponsored; send { func, auth }."));
  if (typeof body.func !== "string" || !Array.isArray(body.auth) || !body.auth.every((a) => typeof a === "string")) {
    return reply(fail(400, "INVALID_PARAMS", "Body must be JSON: { func: base64, auth: base64[] }"));
  }

  let func: xdr.HostFunction;
  let auth: xdr.SorobanAuthorizationEntry[];
  try {
    func = xdr.HostFunction.fromXdr(body.func, "base64");
    auth = (body.auth as string[]).map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64"));
  } catch {
    return reply(fail(400, "INVALID_XDR", "func or auth is not valid XDR."));
  }

  const key = validate(func, auth);
  if (typeof key !== "string") return reply(key);

  const wait = cooldown(key) || takeSlot(key);
  if (wait > 0) {
    return reply(fail(429, "RATE_LIMITED", `${RATE_LIMIT_MESSAGE}: one sponsored transaction per account every 20 s.`), {
      "Retry-After": String(wait),
    });
  }

  try {
    const client = new ChannelsClient({ baseUrl: CHANNELS_URL, apiKey });
    const r = await client.submitSorobanTransaction({ func: body.func, auth: body.auth as string[] });
    return Response.json({ success: true, data: { hash: r.hash, status: r.status, transactionId: r.transactionId } });
  } catch (e) {
    const details = e instanceof PluginClientError ? (e as PluginClientError & { errorDetails?: unknown }).errorDetails : undefined;
    console.error("relay: Channels refused", e instanceof Error ? e.message : e, details ?? "");
    const message = e instanceof Error ? e.message : "Channels submission failed";
    return reply(fail(502, "RELAY_FAILED", `Fee-sponsored submission failed: ${message}`));
  }
}
