"use client";

import dynamic from "next/dynamic";

// three.js stays out of the server render and out of every other page: this is its only importer.
const SaturnHero = dynamic(() => import("./SaturnHero"), { ssr: false });

export default function SaturnStage() {
  return <SaturnHero />;
}
