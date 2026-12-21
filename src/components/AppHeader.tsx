import Link from "next/link";

type Props = { displayName: string; active?: "home" | "mistakes" | "analytics" };

const nav = [
  { key: "home", label: "Home", href: "/" },
  { key: "tests", label: "My tests", href: "/#tests" },
  { key: "mistakes", label: "Mistakes", href: "/review" },
  { key: "analytics", label: "Analytics", href: "/analytics" },
] as const;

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

export function AppHeader({ displayName, active = "home" }: Props) {
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-8 gap-y-3 px-6 py-3.5">
        <Wordmark />
        <nav className="flex flex-grow flex-wrap gap-1">
          {nav.map((item) => {
            const isActive = item.key === active;
            return (
              <Link
                key={item.key}
                href={item.href}
                className={
                  isActive
                    ? "rounded-lg bg-primary-soft px-3.5 py-3 text-[15px] font-semibold text-primary"
                    : "rounded-lg px-3.5 py-3 text-[15px] font-medium text-muted hover:bg-ground hover:text-ink"
                }
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2.5 text-sm font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-white">
            {initial}
          </span>
          {displayName}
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
