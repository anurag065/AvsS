"use client";

import { useEffect, useState } from "react";

type Props = { src: string; alt: string; width: number; height: number; className?: string };

// A full-width image that opens at its natural size on tap, scrollable and pinch-zoomable.
export function ZoomImage({ src, alt, width, height, className = "" }: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${alt}. Tap to zoom`}
        className={`block w-full cursor-zoom-in overflow-hidden rounded-lg border border-line bg-surface ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- crops are served through a signed redirect */}
        <img src={src} alt={alt} width={width} height={height} loading="lazy" className="block h-auto w-full" />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          className="fixed inset-0 z-30 overflow-auto bg-black/90 p-3"
          onClick={() => setOpen(false)}
        >
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="fixed right-4 top-4 z-40 flex min-h-11 items-center rounded-lg bg-surface px-4 text-sm font-bold text-ink"
          >
            Close
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={alt}
            width={width}
            height={height}
            className="mx-auto block h-auto max-w-none cursor-zoom-out"
            style={{ width: `${Math.max(width, 1200)}px`, maxWidth: "none" }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </>
  );
}
