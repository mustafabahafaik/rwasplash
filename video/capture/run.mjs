// Records every clip of the demo video from the live site.
//   node capture/run.mjs                 everything
//   node capture/run.mjs c1 c2 c8 c9     only these (c3 to c7 are one session: any of them runs all five)
// Testnet only. The passkey lives in a virtual authenticator inside this browser and is gone when it closes.
// c5 moves the shared demo clock 30 days ahead; c7 posts the fake NAV and the site restores it by itself.
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { launch, newContext } from "./browser.mjs";
import { CURSOR_SCRIPT, Mouse, sleep } from "./cursor.mjs";
import { cdpFor, OUT, Recorder, sequenceToVideo } from "./recorder.mjs";

const SITE = process.env.SITE ?? "https://rwasplash.vercel.app";
const REPO = "https://github.com/mustafabahafaik/rwasplash";
const ZOOM = 1.25; // like Ctrl and + in a browser: text stays readable in a 1080p video
const TX_LIMIT = 90_000; // a transaction that takes longer: the clip starts over, two tries at most

const only = process.argv.slice(2);
const want = (...ids) => only.length === 0 || ids.some((id) => only.includes(id));
const report = [];

async function attempt(name, fn) {
  for (let n = 1; n <= 2; n++) {
    console.log(`${name} (try ${n})`);
    try {
      const out = await fn();
      report.push(`${name}: ok${n > 1 ? " on the second try" : ""}`);
      return out;
    } catch (e) {
      console.log(`  ${name} failed: ${String(e.message ?? e).split("\n")[0]}`);
      if (n === 2) report.push(`${name}: FAILED twice, ${String(e.message ?? e).split("\n")[0]}`);
    }
  }
  return null;
}

const zoomPage = (page) => page.evaluate((z) => document.documentElement.style.setProperty("zoom", String(z)), ZOOM);

/** Scrolls the page (or the element that holds `locator`) so it sits `top` px from the top, eased. */
const glide = (locator, top = 140, ms = 900) =>
  locator.evaluate(
    (el, { top, ms }) =>
      new Promise((done) => {
        let box = el.parentElement;
        while (box && !(box.scrollHeight > box.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        const view = box ?? document.scrollingElement;
        const from = view.scrollTop;
        const zoom = Number(document.documentElement.style.zoom) || 1;
        const delta = (el.getBoundingClientRect().top - top) / (box ? 1 : zoom) || 0;
        const to = Math.max(0, Math.min(view.scrollHeight - view.clientHeight, from + delta));
        const start = performance.now();
        const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
        const step = (now) => {
          const p = Math.min(1, Math.max(0, (now - start) / ms));
          view.scrollTop = from + (to - from) * ease(p);
          if (p < 1) requestAnimationFrame(step);
          else setTimeout(done, 80);
        };
        requestAnimationFrame(step);
      }),
    { top, ms },
  );

const hit = async (rec, mouse, locator, label, ms) => {
  const box = await locator.boundingBox();
  await mouse.overBox(box, ms);
  await sleep(160);
  rec.mark("click", label, box);
  await mouse.click();
};

const frames = (name) => {
  const dir = join(import.meta.dirname, "tmp", name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return { file: (i) => join(dir, `${String(i).padStart(5, "0")}.jpg`), pattern: join(dir, "%05d.jpg"), done: () => rmSync(dir, { recursive: true, force: true }) };
};

// ---------------------------------------------------------------- c1 and c2: frame by frame, so never a dropped frame

async function intro(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${SITE}/intro?loop=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => document.getAnimations().length > 20, null, { timeout: 20_000, polling: 5 });
  // the intro is Web Animations: hold them all and ask for each moment
  await page.evaluate(() => {
    window.__held = document.getAnimations({ subtree: true });
    for (const a of window.__held) a.pause();
  });
  const f = frames("c1");
  for (let i = 0; i < 72; i++) {
    await page.evaluate((t) => { for (const a of window.__held) a.currentTime = t; }, (i * 1000) / 30);
    await page.screenshot({ path: f.file(i), type: "jpeg", quality: 95 });
  }
  sequenceToVideo(f.pattern, 30, join(OUT, "c1_intro.mp4"));
  f.done();
  await ctx.close();
}

async function film(browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.goto(`${SITE}/film?t=0`);
  await page.waitForFunction(() => window.__film, null, { timeout: 60_000 });
  const shoot = async (name, fps, from, to) => {
    const f = frames(name);
    const n = Math.round((to - from) * fps);
    for (let i = 0; i < n; i++) {
      await page.evaluate((t) => window.__film.seek(t), from + i / fps);
      await page.screenshot({ path: f.file(i), type: "jpeg", quality: 95 });
    }
    sequenceToVideo(f.pattern, 30, join(OUT, `${name}.mp4`));
    f.done();
  };
  await shoot("c2_film", 30, 0, 12);
  // the first seven seconds again with four times the frames: the edit plays them slowly under the voice
  await shoot("c2_film_slow", 120, 0, 7);
  await ctx.close();
}

// ---------------------------------------------------------------- c3 to c7: one visitor, one session

async function session(browser) {
  const ctx = await newContext(browser);
  await ctx.addInitScript(CURSOR_SCRIPT);
  const page = await ctx.newPage();
  const cdp = await cdpFor(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const mouse = new Mouse(page);
  let rec = null;
  // what the network says about the transaction in flight
  const sends = (r) => r.method() === "POST" && /\/api\/(relay|test-usdc|demo\/)/.test(r.url());
  page.on("request", (r) => sends(r) && rec?.mark("tx_sent", new URL(r.url()).pathname));
  page.on("response", (r) => sends(r.request()) && rec?.mark("tx_confirmed", new URL(r.url()).pathname));

  const record = async (name, fn) =>
    attempt(name, async () => {
      rec = new Recorder(page, name);
      await rec.start();
      await sleep(500);
      try {
        await fn(rec);
        await rec.stop();
        rec.save(rec.values ? { values: rec.values } : {});
        return true;
      } catch (e) {
        await page.screenshot({ path: join(OUT, `${name}.error.png`) });
        await rec.stop();
        throw e;
      } finally {
        rec = null;
      }
    });
  /** Waits for a success text; an error on the page ends the try at once. */
  const result = async (good, bad) => {
    const first = bad ? Promise.race([good.waitFor({ timeout: TX_LIMIT }), bad.waitFor({ timeout: TX_LIMIT }).then(async () => Promise.reject(new Error(`page says: ${await bad.innerText()}`)))]) : good.waitFor({ timeout: TX_LIMIT });
    await first;
    return good;
  };
  const section = (title) => page.locator("section").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

  await page.goto(`${SITE}/app`, { waitUntil: "networkidle" }).catch(() => undefined);
  await zoomPage(page);
  await page.getByText("Vault mode").first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  await sleep(2500);

  // each clip needs the one before it: the first one that fails twice ends the session
  const ok3 = await record("c3_passkey", async (r) => {
    await hit(r, mouse, page.getByRole("button", { name: "Continue with passkey" }), "Continue with passkey", 1000);
    r.mark("passkey", "virtual authenticator confirms");
    const address = page.locator("header span.font-mono[title^='C']");
    await result(address, page.locator("main > p.text-danger"));
    r.mark("result_shown", "connected", await address.boundingBox());
    await sleep(600);
    await page.locator("p", { hasText: "Updated" }).first().waitFor({ timeout: 30_000 });
    const b = await address.boundingBox();
    await mouse.to(b.x + b.width / 2, b.y + b.height + 14, 800);
    r.mark("show", "address", b);
    await sleep(2200);
    await r.still("connected");
  });
  if (!ok3) return ctx.close();

  const ok4 = await record("c4_deposit", async (r) => {
    const faucet = section("Get test USDC");
    if (!(await faucet.getByText(/test USDC sent|already got/).count())) {
      await hit(r, mouse, faucet.getByRole("button", { name: "Get test USDC" }), "Get test USDC", 800);
      const sent = await result(faucet.getByText(/test USDC sent/), faucet.locator(".text-danger"));
      r.mark("result_shown", "test USDC", await sent.boundingBox());
    }
    await page.waitForFunction(() => /\$1,000\.00/.test(document.querySelector("[aria-label='Your balances']")?.textContent ?? ""), null, { timeout: 30_000 });
    await sleep(700);
    const form = page.locator("#deposit section");
    const input = form.locator("input");
    await hit(r, mouse, input, "amount", 900);
    await input.fill("");
    await input.pressSequentially("1000", { delay: 130 });
    const get = form.locator("p", { hasText: "You get:" });
    await get.getByText("~").waitFor({ timeout: 20_000 });
    await mouse.to(mouse.x + 160, mouse.y + 50, 350);
    r.mark("show", "you get", await get.boundingBox());
    await sleep(1200);
    await r.still("preview");
    await sleep(300);
    await hit(r, mouse, form.getByRole("button", { name: "Deposit", exact: true }), "Deposit", 600);
    const good = await result(form.locator("[role=status]", { hasText: "Success" }), form.locator("[role=status]", { hasText: "Error" }));
    r.mark("result_shown", "deposited", await good.boundingBox());
    await page.waitForFunction(() => !/Your savings \(spUSD\)\$0\.00/.test(document.querySelector("[aria-label='Your balances']")?.textContent ?? ""), null, { timeout: 30_000 });
    const card = page.locator("[aria-label='Your balances'] .card").nth(1);
    r.mark("show", "savings card", await card.boundingBox());
    await sleep(2500);
    await r.still("deposited");
  });

  if (!ok4) return ctx.close();

  const panel = page.locator("#demo-controls");
  const ok5 = await record("c5_advance", async (r) => {
    await glide(panel, 150, 900);
    await hit(r, mouse, panel.getByRole("button", { name: "+30 days" }), "+30 days", 900);
    const line = await result(panel.getByText(/Your savings \$/), panel.locator("[role=alert]"));
    await sleep(250);
    await glide(line, 560, 600);
    r.mark("result_shown", "savings grew", await line.boundingBox());
    const [, before, after, gain] = (await line.innerText()).match(/(\$[\d,.]+) → (\$[\d,.]+) \(([+-]\$[\d,.]+)\)/);
    r.values = { before, after, gain }; // the edit prints these, so they always match the page
    r.mark("show", "advance box", await line.locator("xpath=..").boundingBox());
    await sleep(2400);
    await r.still("grew");
    const rewards = section("Savings campaign");
    await page.waitForFunction(() => {
      const s = [...document.querySelectorAll("section")].find((x) => x.querySelector("h2")?.textContent === "Savings campaign");
      return s && !/Earned, claimable\$0\.00/.test(s.textContent);
    }, null, { timeout: 20_000 }).catch(() => undefined);
    await glide(rewards, 200, 1100);
    r.mark("show", "rewards", await rewards.boundingBox());
    await sleep(2600);
    await r.still("rewards");
  });

  if (!ok5) return ctx.close();

  const ok6 = await record("c6_withdraw", async (r) => {
    const form = page.locator("#withdraw section");
    await glide(form, 120, 900);
    const input = form.locator("input").first();
    await hit(r, mouse, input, "amount", 800);
    await input.fill("");
    await input.pressSequentially("20", { delay: 150 });
    await form.getByText(/USDC$/).filter({ hasText: /^1\d\.\d\d USDC$/ }).waitFor({ timeout: 20_000 });
    r.mark("show", "fee", await form.locator("p", { hasText: "Fee (0.1%)" }).boundingBox());
    await sleep(900);
    await hit(r, mouse, form.getByRole("button", { name: "Withdraw now" }), "Withdraw now", 600);
    const good = await result(form.locator("[role=status]", { hasText: "Success" }), form.locator("[role=status]", { hasText: "Error" }));
    r.mark("result_shown", "withdrawn", await good.boundingBox());
    await sleep(1800);
    const left = form.locator("p", { hasText: "Left today" }).first();
    r.mark("show", "left today", await left.boundingBox());
    await sleep(1600);
    await r.still("withdrawn");
  });

  if (!ok6) return ctx.close();

  await record("c7_attack", async (r) => {
    await glide(panel, 150, 900);
    await hit(r, mouse, panel.getByRole("button", { name: /^Attack/ }), "Attack", 900);
    const line = await result(panel.getByText(/Vault rejected NAV/), panel.locator("[role=alert]"));
    await sleep(250);
    const box = line.locator("xpath=..");
    await glide(box, 520, 600);
    r.mark("result_shown", "rejected", await line.boundingBox());
    const [proposed, kept] = (await line.innerText()).match(/\d+\.\d+/g).map(Number);
    r.values = { proposed, kept };
    r.mark("show", "red box", await box.boundingBox());
    await sleep(2400);
    await r.still("rejected");
    const links = box.locator("a");
    const n = await links.count();
    let link = links.nth(n - 1);
    for (let i = 0; i < n; i++) if (/sync/i.test(await links.nth(i).innerText())) link = links.nth(i);
    const popup = ctx.waitForEvent("page", { timeout: 20_000 });
    await hit(r, mouse, link, "transaction link", 700);
    const explorer = await popup;
    await sleep(500);
    // the explorer opens in its own tab: its own recording
    await explorer.setViewportSize({ width: 1920, height: 1080 });
    await explorer.waitForLoadState("domcontentloaded");
    await explorer.getByText(/Transaction/).first().waitFor({ timeout: 45_000 });
    await sleep(3500);
    await zoomPage(explorer);
    await sleep(800);
    const r2 = new Recorder(explorer, "c7b_explorer");
    await r2.start();
    const m2 = new Mouse(explorer);
    await sleep(400);
    await m2.to(760, 420, 800);
    await sleep(1200);
    const call = explorer.getByText(/Rejected/).first();
    await call.waitFor({ timeout: 20_000 });
    const cb = await call.boundingBox();
    await m2.to(cb.x + cb.width * 0.6, cb.y + cb.height + 34, 800);
    r2.mark("show", "rejected call", cb);
    await sleep(1800);
    await r2.still("tx");
    await r2.stop();
    r2.save({ url: explorer.url() });
    await explorer.close();
  });
  await ctx.close();
}

// ---------------------------------------------------------------- c8 and c9

async function usage(browser) {
  const ctx = await newContext(browser);
  await ctx.addInitScript(CURSOR_SCRIPT);
  const page = await ctx.newPage();
  await page.goto(`${SITE}/usage`, { waitUntil: "networkidle" }).catch(() => undefined);
  await zoomPage(page);
  await page.getByText("live · Stellar mainnet").waitFor({ timeout: 30_000 });
  await sleep(2000);
  const mouse = new Mouse(page);
  const r = new Recorder(page, "c8_usage");
  await r.start();
  await sleep(400);
  const meter = page.locator("section", { hasText: "Idle capital meter" }).last();
  await mouse.to(620, 420, 800);
  r.mark("show", "idle capital meter", await meter.boundingBox());
  await sleep(1800);
  await r.still("meter");
  const calc = page.locator("section", { has: page.getByRole("heading", { name: /Why balance/ }) }).last();
  await glide(calc, 70, 1500);
  const bots = calc.locator("input").first();
  await hit(r, mouse, bots, "bot accounts", 800);
  await page.keyboard.press("Control+A");
  for (const n of ["100", "500", "1000"]) {
    await page.keyboard.press("Control+A");
    await page.keyboard.type(n, { delay: 110 });
    await sleep(650);
  }
  await bots.evaluate((el) => el.blur()); // no focus ring in the close-up
  const roi = calc.locator("p", { hasText: "Bot return on cost" });
  const rb = await roi.boundingBox();
  await mouse.to(rb.x + rb.width - 130, rb.y + rb.height + 26, 700);
  r.mark("show", "bot return", rb);
  r.mark("show", "calculator", await calc.boundingBox());
  await sleep(2200);
  await r.still("calculator");
  await r.stop();
  r.save();
  await ctx.close();
}

async function readme(browser) {
  const ctx = await newContext(browser);
  await ctx.addInitScript(CURSOR_SCRIPT);
  const page = await ctx.newPage();
  await page.goto(REPO, { waitUntil: "load" });
  await zoomPage(page);
  const article = page.locator("article.markdown-body").first();
  await article.waitFor({ timeout: 30_000 });
  // the README still says "coming soon" about this very video
  await article.evaluate((el) => {
    for (const s of el.querySelectorAll("strong")) if (/coming soon/.test(s.textContent)) s.textContent = "Demo video";
  });
  await sleep(2500);
  const mouse = new Mouse(page);
  const r = new Recorder(page, "c9_readme");
  await r.start();
  await sleep(900);
  await glide(article, 90, 1300);
  await sleep(700);
  const badges = article.locator("p", { has: page.locator("img") }).first();
  const b = await badges.boundingBox();
  if (b) {
    await mouse.to(b.x + 420, b.y + b.height + 18, 800);
    r.mark("show", "badges", b);
  }
  await sleep(2600);
  await r.still("readme");
  await r.stop();
  r.save();
  await ctx.close();
}

const browser = await launch();
try {
  if (want("c1")) await attempt("c1_intro", () => intro(browser));
  if (want("c2")) await attempt("c2_film", () => film(browser));
  if (want("c3", "c4", "c5", "c6", "c7")) await session(browser);
  if (want("c8")) await attempt("c8_usage", () => usage(browser));
  if (want("c9")) await attempt("c9_readme", () => readme(browser));
} finally {
  await browser.close();
}
console.log(`\n${report.join("\n")}`);
