"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavItem = { key: string; label: string; href: string; match: (pathname: string) => boolean };

const NAV: NavItem[] = [
  { key: "home", label: "Home", href: "/", match: (p) => p === "/" },
  { key: "tests", label: "My tests", href: "/#tests", match: (p) => p.startsWith("/tests/") || p.startsWith("/attempts/") || p.startsWith("/new") },
  { key: "mistakes", label: "Mistakes", href: "/review", match: (p) => p === "/review" },
  { key: "analytics", label: "Analytics", href: "/analytics", match: (p) => p.startsWith("/analytics") },
];

// Header navigation with the current section highlighted from the pathname.
export function NavLinks() {
  const pathname = usePathname() ?? "/";
  return (
    <nav className="flex flex-grow flex-wrap gap-1" aria-label="Main">
      {NAV.map((item) => {
        const isActive = item.match(pathname);
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={
              isActive
                ? "rounded-lg bg-primary-soft px-3.5 py-3 text-[15px] font-semibold text-primary hover:text-primary"
                : "rounded-lg px-3.5 py-3 text-[15px] font-medium text-muted hover:bg-ground hover:text-ink"
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
