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

/** Shared top bar: demo clock line, logo, Home / App / Usage, and an optional right-hand slot (wallet). */
export default function SiteHeader({ right }: { right?: React.ReactNode }) {
  const path = usePathname();
  return (
    <header className="flex flex-col gap-2">
      <DemoClockLine />
      <div className="flex flex-wrap items-center justify-between gap-4">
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
                  className={`rounded-md px-2.5 py-1 ${
                    active
                      ? "bg-pink/15 text-pink-strong"
                      : "text-muted hover:text-text"
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          {right}
        </div>
      </div>
    </header>
  );
}
