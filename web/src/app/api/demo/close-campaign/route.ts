// POST /api/demo/close-campaign: vault.close_epoch once the campaign has ended
// (unspent sponsor budget goes back to the sponsor).
import { closeCampaign, runDemo } from "@/lib/server/demo";

export async function POST() {
  return runDemo("close-campaign", closeCampaign);
}
