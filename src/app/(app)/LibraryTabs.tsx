"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";

export type TabKey = "to-attempt" | "attempted";

type Tab = { key: TabKey; label: string; count: number };

type Props = {
  tabs: Tab[];
  initial: TabKey;
  panels: Record<TabKey, ReactNode>;
};

// Two tabs with real tab semantics. The selection lives in the URL (?tab=) so back and refresh
// keep it; the panels themselves are rendered by the server.
export function LibraryTabs({ tabs, initial, panels }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const buttons = useRef<Map<TabKey, HTMLButtonElement>>(new Map());

  // The URL is the single source of truth, so back, refresh and links all agree.
  const fromUrl = params.get("tab");
  const selected: TabKey = fromUrl === "to-attempt" || fromUrl === "attempted" ? fromUrl : initial;

  function select(key: TabKey, focus = false) {
    const next = new URLSearchParams(params.toString());
    next.set("tab", key);
    router.push(`?${next.toString()}`, { scroll: false });
    if (focus) buttons.current.get(key)?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent, index: number) {
    const keys = tabs.map((t) => t.key);
    let to = -1;
    if (e.key === "ArrowRight") to = (index + 1) % keys.length;
    else if (e.key === "ArrowLeft") to = (index - 1 + keys.length) % keys.length;
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = keys.length - 1;
    if (to < 0) return;
    e.preventDefault();
    select(keys[to], true);
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div role="tablist" aria-label="Your tests" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t, i) => {
          const active = t.key === selected;
          return (
            <button
              key={t.key}
              ref={(el) => {
                if (el) buttons.current.set(t.key, el);
              }}
              role="tab"
              id={`tab-${t.key}`}
              type="button"
              aria-selected={active}
              aria-controls={`panel-${t.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => select(t.key)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3.5 text-[15px] font-semibold ${
                active ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label}
              <span className={`rounded-md px-1.5 text-xs ${active ? "bg-primary-soft text-primary" : "bg-field text-muted"}`}>{t.count}</span>
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div
          key={t.key}
          role="tabpanel"
          id={`panel-${t.key}`}
          aria-labelledby={`tab-${t.key}`}
          hidden={t.key !== selected}
          tabIndex={0}
          className="outline-none"
        >
          {panels[t.key]}
        </div>
      ))}
    </div>
  );
}
