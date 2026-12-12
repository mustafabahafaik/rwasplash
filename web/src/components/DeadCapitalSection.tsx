// Server components: the dead capital meter, prerendered with the snapshot
// and streamed in with live Horizon data at request time.
import { Suspense } from "react";
import { connection } from "next/server";
import { getDeadCapital, snapshotDeadCapital } from "@/lib/server/deadCapital";
import DeadCapitalMeter from "./DeadCapitalMeter";

async function LiveDeadCapitalMeter() {
  await connection(); // read at request time (cached 10 min in memory), never at build time
  return <DeadCapitalMeter data={await getDeadCapital()} />;
}

export default function DeadCapitalSection() {
  return (
    <Suspense fallback={<DeadCapitalMeter data={snapshotDeadCapital()} loading />}>
      <LiveDeadCapitalMeter />
    </Suspense>
  );
}
