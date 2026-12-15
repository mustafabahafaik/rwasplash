// Server components: the idle capital meter, prerendered with the snapshot
// and streamed in with live Horizon data at request time.
import { Suspense } from "react";
import { connection } from "next/server";
import { getIdleCapital, snapshotIdleCapital } from "@/lib/server/idleCapital";
import IdleCapitalMeter from "./IdleCapitalMeter";

async function LiveIdleCapitalMeter() {
  await connection(); // read at request time (cached 10 min in memory), never at build time
  return <IdleCapitalMeter data={await getIdleCapital()} />;
}

export default function IdleCapitalSection() {
  return (
    <Suspense fallback={<IdleCapitalMeter data={snapshotIdleCapital()} loading />}>
      <LiveIdleCapitalMeter />
    </Suspense>
  );
}
