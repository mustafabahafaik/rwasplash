import type { Metadata } from "next";
import IntroLogo from "@/components/IntroLogo";

// For recording the opening intro: /intro plays it once, /intro?loop=1 forever (1 s between rounds),
// without flying into a top bar. Not for search engines.
export const metadata: Metadata = {
  title: "RWASplash intro",
  robots: { index: false, follow: false },
};

export default function IntroPage() {
  return <IntroLogo demo />;
}
