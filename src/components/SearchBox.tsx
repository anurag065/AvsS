"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

type Props = { param?: string; placeholder: string; label: string };

// A search field whose value lives in the URL (?q=), so the server renders the filtered list and
// refresh, back and shared links keep it. Typing is debounced before the URL changes.
export function SearchBox({ param = "q", placeholder, label }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromUrl = params.get(param) ?? "";
  const [value, setValue] = useState(fromUrl);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the field in step when the URL changes from elsewhere (back button, a cleared filter).
  const lastUrl = useRef(fromUrl);
  useEffect(() => {
    if (lastUrl.current !== fromUrl) {
      lastUrl.current = fromUrl;
      setValue(fromUrl);
    }
  }, [fromUrl]);

  function push(next: string) {
    const p = new URLSearchParams(params.toString());
    if (next.trim()) p.set(param, next.trim());
    else p.delete(param);
    lastUrl.current = next.trim();
    const s = p.toString();
    startTransition(() => router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  }

  function onChange(next: string) {
    setValue(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => push(next), 250);
  }

  return (
    <div className="relative flex w-full max-w-[360px] items-center">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute left-3 text-muted-2">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (timer.current) clearTimeout(timer.current);
            push(value);
          }
        }}
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        className="min-h-11 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-[15px] font-medium text-ink outline-none placeholder:text-muted-2 focus:border-primary focus:ring-2 focus:ring-primary-soft"
      />
      {pending ? <span className="absolute right-3 text-xs text-muted-2">…</span> : null}
    </div>
  );
}
