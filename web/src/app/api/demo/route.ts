// GET /api/demo: 200 when the demo controls are enabled (DEMO_MODE=true), else 404.
import { connection } from "next/server";
import { demoEnabled } from "@/lib/server/demo";

export async function GET() {
  await connection(); // read DEMO_MODE per request, never at build time
  if (!demoEnabled()) return new Response("Not found", { status: 404 });
  return Response.json({ enabled: true });
}
