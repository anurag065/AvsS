import type { Metadata } from "next";
import Link from "next/link";
import { QuestionCard } from "@/components/QuestionCard";
import { requireUser } from "@/lib/auth/session";
import { loadMistakes } from "@/lib/db/mistakes";

export const metadata: Metadata = { title: "Mistakes" };

function chip(active: boolean) {
  return `flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold ${
    active ? "border-primary bg-primary-soft text-primary hover:text-primary" : "border-line bg-white text-muted hover:border-muted-2 hover:text-ink"
  }`;
}

export default async function MistakesPage({
  searchParams,
}: {
  searchParams: Promise<{ paper?: string; topic?: string; revised?: string }>;
}) {
  const user = await requireUser();
  const { paper, topic, revised } = await searchParams;
  const showRevised = revised === "1";
  const { groups, openAttempts } = await loadMistakes(user.id);

  const papers = groups.map((g) => g.test);
  const topics = [...new Set(groups.flatMap((g) => g.items.map((i) => i.question.topic ?? "Untagged")))].sort();
  const href = (p: { paper?: string | null; topic?: string | null; revised?: boolean }) => {
    const s = new URLSearchParams();
    const pp = p.paper === undefined ? paper : p.paper;
    const tt = p.topic === undefined ? topic : p.topic;
    const rr = p.revised === undefined ? showRevised : p.revised;
    if (pp) s.set("paper", pp);
    if (tt) s.set("topic", tt);
    if (rr) s.set("revised", "1");
    const q = s.toString();
    return q ? `/review?${q}` : "/review";
  };

  const visible = groups
    .filter((g) => !paper || g.test.id === paper)
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => (!topic || (i.question.topic ?? "Untagged") === topic) && (showRevised || !i.note?.revisedAt)),
    }))
    .filter((g) => g.items.length > 0);
  const totalWrong = groups.reduce((s, g) => s + g.items.length, 0);
  const totalRevised = groups.reduce((s, g) => s + g.items.filter((i) => i.note?.revisedAt).length, 0);
  const shown = visible.reduce((s, g) => s + g.items.length, 0);

  return (
    <main className="mx-auto flex w-full max-w-[900px] min-w-0 flex-col gap-6 px-6 pb-14 pt-9">
      <div>
        <h1 className="font-display text-[34px] font-bold leading-[1.15]">Mistakes</h1>
        <p className="mt-2 text-base text-muted">
          Questions you got wrong in your latest attempt of each paper. Mark one as revised once you have understood it.
        </p>
        <p className="mt-1 text-sm text-muted">
          {totalWrong - totalRevised} to revise · {totalRevised} revised
          {openAttempts ? ` · ${openAttempts} paper${openAttempts === 1 ? "" : "s"} hidden while an attempt is open` : ""}
        </p>
      </div>

      {groups.length ? (
        <div className="flex flex-col gap-3">
          {papers.length > 1 ? (
            <nav aria-label="Filter by paper" className="flex flex-wrap gap-2">
              <Link href={href({ paper: null })} aria-current={!paper ? "page" : undefined} className={chip(!paper)}>
                All papers
              </Link>
              {papers.map((p) => (
                <Link key={p.id} href={href({ paper: p.id })} aria-current={paper === p.id ? "page" : undefined} className={chip(paper === p.id)}>
                  {p.code}
                </Link>
              ))}
            </nav>
          ) : null}
          <nav aria-label="Filter by topic" className="flex flex-wrap gap-2">
            <Link href={href({ topic: null })} aria-current={!topic ? "page" : undefined} className={chip(!topic)}>
              All topics
            </Link>
            {topics.map((t) => (
              <Link key={t} href={href({ topic: t })} aria-current={topic === t ? "page" : undefined} className={chip(topic === t)}>
                {t}
              </Link>
            ))}
          </nav>
          <Link href={href({ revised: !showRevised })} className="self-start text-sm font-semibold">
            {showRevised ? "Hide revised" : `Show revised (${totalRevised})`}
          </Link>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-base text-muted">
          {openAttempts ? "Finish your open attempt to see its mistakes here." : "No mistakes yet. Finish a test and the questions you got wrong will collect here."}
        </div>
      ) : shown === 0 ? (
        <div className="rounded-xl border border-line bg-white p-8 text-base text-muted">
          {showRevised ? "Nothing matches these filters." : "Everything here is revised. Show revised to see them again."}
        </div>
      ) : null}

      {visible.map((g) => (
        <section key={g.test.id} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="font-display text-[22px] font-bold">{g.test.code}</h2>
            <span className="text-sm text-muted">
              {[g.test.coachingName, g.test.title].filter(Boolean).join(" · ")} · attempt {g.attemptNo} · {g.items.length} shown
            </span>
            <span className="flex-grow" />
            <Link href={`/tests/${g.test.id}/review?show=wrong`} className="text-sm font-semibold">
              Open paper review
            </Link>
          </div>
          {g.items.map((i) => (
            <QuestionCard key={i.question.id} testId={g.test.id} question={i.question} pick={i.pick} hasAttempt note={i.note} />
          ))}
        </section>
      ))}
    </main>
  );
}
