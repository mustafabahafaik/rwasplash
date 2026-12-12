// POST /api/demo/fund-campaign: the sponsor (SPONSOR_SECRET) funds a 1,000 USDC,
// 30-day reward campaign with vault.fund_epoch. Mints 1,000 test USDC to the
// sponsor first when it is out of USDC.
import { fundCampaign, runDemo } from "@/lib/server/demo";

export async function POST() {
  return runDemo("fund-campaign", fundCampaign);
}
