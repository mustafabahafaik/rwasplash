// POST /api/test-usdc { address }
// Testnet faucet for our mock USDC. Runs on the server only: the usdc-issuer
// secret (USDC_ISSUER_SECRET in web/.env.local) never reaches the browser.
//
// 0. A C address (passkey smart account) needs no XLM and no trustline: mint
//    straight to it, same daily limit.
// 1. Account missing on testnet -> fund it with friendbot.
// 2. No USDC trustline -> reply "need_trustline"; the browser signs a
//    changeTrust with the connected wallet and calls again.
// 3. Otherwise mint 1,000 USDC, at most once a day per address (in memory).
//
// Route rate limit (20 s, all visitors): checked first, but the slot is only
// taken by a mint. The "need_trustline" reply signs nothing with our keys,
// so the browser's follow-up call right after the trustline still goes through.
import { Asset, Keypair, StrKey, contract, rpc } from "@stellar/stellar-sdk";
import { config, SCALE } from "@/lib/config";
import { usdcClient } from "@/lib/contracts";
import { accountExists, trustlineBalance } from "@/lib/ledger";
import { cooldown, rateLimited, takeSlot } from "@/lib/server/rateLimit";

const MINT_AMOUNT = BigInt(1_000 * SCALE);
const DAY_MS = 24 * 60 * 60 * 1000;

// Survives dev hot reloads; resets when the server restarts (good enough for a demo).
const g = globalThis as typeof globalThis & { __testUsdcMints?: Map<string, number> };
const lastMint = (g.__testUsdcMints ??= new Map<string, number>());

const json = (body: object, status = 200) => Response.json(body, { status });

const ROUTE = "test-usdc";

export async function POST(request: Request) {
  const busy = cooldown(ROUTE);
  if (busy > 0) return rateLimited(busy);

  let address: unknown;
  try {
    ({ address } = await request.json());
  } catch {
    return json({ status: "error", error: "Body must be JSON: { address }" }, 400);
  }
  const smart = typeof address === "string" && StrKey.isValidContract(address);
  if (typeof address !== "string" || (!smart && !StrKey.isValidEd25519PublicKey(address))) {
    return json({ status: "error", error: "Not a valid Stellar address (G... or a C... smart account)" }, 400);
  }

  const secret = process.env.USDC_ISSUER_SECRET?.trim();
  if (!secret || !config.contracts.usdc) {
    return json({ status: "error", error: "Faucet not configured: USDC_ISSUER_SECRET or NEXT_PUBLIC_USDC_ID missing" }, 500);
  }
  let issuer: Keypair;
  try {
    issuer = Keypair.fromSecret(secret);
  } catch {
    return json({ status: "error", error: "USDC_ISSUER_SECRET is not a valid secret key" }, 500);
  }
  const asset = new Asset("USDC", issuer.publicKey());
  if (asset.contractId(config.networkPassphrase) !== config.contracts.usdc) {
    return json({ status: "error", error: "USDC_ISSUER_SECRET does not match NEXT_PUBLIC_USDC_ID" }, 500);
  }

  const server = new rpc.Server(config.rpcUrl);

  // 1. Create the account with friendbot if it does not exist yet.
  let funded = false;
  let trusted: bigint | null = null;
  if (!smart) {
    try {
      if (!(await accountExists(server, address))) {
        try {
          await server.fundAddress(address, config.friendbotUrl);
          funded = true;
        } catch (e) {
          console.error("friendbot:", e);
          return json({ status: "error", error: "Friendbot could not fund your account. Try again in a minute." }, 502);
        }
      }
      trusted = await trustlineBalance(server, address, asset);
    } catch (e) {
      console.error("rpc:", e);
      return json({ status: "error", error: "Could not reach Stellar testnet. Try again in a minute." }, 502);
    }
  }

  // 2. A classic account must trust our USDC before it can receive it.
  if (!smart && trusted === null) {
    return json({ status: "need_trustline", code: asset.getCode(), issuer: asset.getIssuer(), funded });
  }

  // 3. Rate limit, then mint. The slot is taken before the mint so two
  //    parallel requests cannot both pass, and released if the mint fails.
  const now = Date.now();
  const prev = lastMint.get(address);
  if (prev !== undefined && now - prev < DAY_MS) {
    return json({ status: "limited", nextAt: prev + DAY_MS }, 429);
  }
  const wait = takeSlot(ROUTE);
  if (wait > 0) return rateLimited(wait);
  lastMint.set(address, now);

  try {
    const { signTransaction } = contract.basicNodeSigner(issuer, config.networkPassphrase);
    const usdc = await usdcClient({ publicKey: issuer.publicKey(), signTransaction });
    const tx = await usdc.mint({ to: address, amount: MINT_AMOUNT });
    const sent = await tx.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    return json({ status: "minted", amount: Number(MINT_AMOUNT) / SCALE, hash, funded });
  } catch (e) {
    lastMint.delete(address);
    console.error("mint:", e);
    return json({ status: "error", error: "Minting test USDC failed. Try again in a minute." }, 502);
  }
}
