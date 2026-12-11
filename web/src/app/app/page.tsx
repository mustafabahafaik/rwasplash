import type { Metadata } from "next";
import SavingsApp from "@/components/SavingsApp";

export const metadata: Metadata = {
  title: "Savings · RWASplash",
};

export default function AppPage() {
  return <SavingsApp />;
}
