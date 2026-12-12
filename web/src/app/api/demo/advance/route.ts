// POST /api/demo/advance { days: 7 | 30 }: MockEtherfuse.demo_advance(days, 350), then vault.sync_nav.
import { advance, DemoFailure, runDemo } from "@/lib/server/demo";

export async function POST(request: Request) {
  return runDemo("advance", async () => {
    const body = (await request.json().catch(() => ({}))) as { days?: unknown };
    if (body.days !== 7 && body.days !== 30) throw new DemoFailure(400, "days must be 7 or 30.");
    return advance(body.days);
  });
}
