"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import DemoClockLine from "./DemoClockLine";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/app", label: "App" },
  { href: "/usage", label: "Usage" },
] as const;

/** Shared top bar: logo and Home / App / Usage on the left; demo clock badge, theme and wallet on the right. */
export default function SiteHeader({ right }: { right?: React.ReactNode }) {
  const path = usePathname();
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex items-center gap-6">
        <Link href="/" aria-label="RWASplash home" className="rounded-md">
          <Logo />
        </Link>
        <nav aria-label="Main" className="flex gap-1 text-sm">
          {LINKS.map((l) => {
            const active = path === l.href;
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-[2px] px-2.5 py-1 ${active ? "bg-pink/15 text-pink-strong" : "text-muted hover:text-text"}`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="flex items-center gap-3">
        <DemoClockLine />
        <ThemeToggle />
        {right}
      </div>
    </header>
  );
}
