import Link from "next/link";
import { NavLinks } from "./NavLinks";
import { ThemeToggle } from "./ThemeToggle";

type Props = { displayName: string };

export function Wordmark() {
  return (
    <Link
      href="/"
      className="flex items-baseline gap-1.5 font-display text-[22px] font-bold text-ink hover:text-ink"
    >
      <span className="text-primary">A</span>
      <span className="text-sm text-muted">vs</span>
      <span className="text-review">S</span>
    </Link>
  );
}

export function AppHeader({ displayName }: Props) {
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-8 gap-y-3 px-6 py-3.5">
        <Wordmark />
        <NavLinks />
        <div className="flex items-center gap-2.5 text-sm font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white">
            {initial}
          </span>
          {displayName}
          <ThemeToggle className="ml-1" />
          <form action="/auth/signout" method="post">
            <button
              type="submit"
              className="ml-1 px-2 py-2 text-xs font-medium text-muted hover:text-ink"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
