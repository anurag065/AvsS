import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { isCoachingEnabled } from "@/lib/coachings";
import { createClient } from "@/lib/supabase/server";
import { NewTestFlow } from "./NewTestFlow";

export const metadata: Metadata = { title: "New test" };

export default async function NewTestPage({
  searchParams,
}: {
  searchParams: Promise<{ coaching?: string }>;
}) {
  await requireUser();
  const { coaching: slug } = await searchParams;
  const supabase = await createClient();

  // Step 1: pick the coaching. Only enabled coachings can be chosen; the rest are shown locked.
  if (!slug || !isCoachingEnabled(slug)) {
    const { data: coachings } = await supabase.from("coachings").select("id, name, slug").order("created_at");
    return <PickCoaching coachings={coachings ?? []} />;
  }

  // Step 2 onwards: the existing upload flow.
  const { data: coaching } = await supabase.from("coachings").select("id, name, slug").eq("slug", slug).maybeSingle();
  if (!coaching) redirect("/new");
  return <NewTestFlow coaching={{ name: coaching.name, slug: coaching.slug }} />;
}

function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="4" y="9" width="12" height="8" rx="1.5" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" strokeLinecap="round" />
    </svg>
  );
}

function PickCoaching({ coachings }: { coachings: { id: string; name: string; slug: string }[] }) {
  return (
    <>
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-4 gap-y-2 px-6 py-3 text-sm font-semibold">
          <span className="text-primary">1 Coaching</span>
          <span className="text-muted-2">/</span>
          <span className="text-muted">2 Upload</span>
          <span className="text-muted-2">/</span>
          <span className="text-muted">3 Set up</span>
          <span className="text-muted-2">/</span>
          <span className="text-muted">4 Test</span>
          <span className="flex-grow" />
          <Link href="/" className="py-3">
            Cancel
          </Link>
        </div>
      </div>

      <main className="mx-auto flex max-w-[1160px] flex-col gap-6 px-6 pb-14 pt-9">
        <div>
          <h1 className="font-display text-[34px] font-bold leading-[1.15]">Pick the coaching</h1>
          <p className="mt-2 text-base text-muted">Whose test paper are you adding?</p>
        </div>
        <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {coachings.map((c) => {
            const enabled = isCoachingEnabled(c.slug);
            return (
              <li key={c.id}>
                {enabled ? (
                  <Link
                    href={`/new?coaching=${encodeURIComponent(c.slug)}`}
                    className="flex min-h-[112px] flex-col justify-between gap-3 rounded-xl border-2 border-primary bg-surface p-5 text-ink hover:bg-primary-soft hover:text-ink"
                  >
                    <span className="font-display text-xl font-bold">{c.name}</span>
                    <span className="text-sm font-semibold text-primary">Select →</span>
                  </Link>
                ) : (
                  <div
                    aria-disabled="true"
                    className="flex min-h-[112px] select-none flex-col justify-between gap-3 rounded-xl border border-line bg-ground p-5 text-muted-2"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-display text-xl font-bold">{c.name}</span>
                      <LockIcon />
                    </span>
                    <span className="text-sm font-semibold">Coming later</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}
