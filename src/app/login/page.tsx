import type { Metadata } from "next";
import { signIn } from "./actions";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = { title: "Sign in" };

const messages: Record<string, string> = {
  "not-allowed": "That email is not on the list for this app.",
  "sign-in-failed": "Sign-in did not go through. Try again in a minute.",
  "link-invalid": "That sign-in link has expired or was already used. Sign in with your email instead.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error, next } = await searchParams;

  return (
    <main className="relative mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-16">
      <ThemeToggle className="absolute right-6 top-6" />
      <div className="mb-8 flex items-baseline gap-1.5 font-display text-3xl font-bold">
        <span className="text-primary">A</span>
        <span className="text-base text-muted">vs</span>
        <span className="text-review">S</span>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-7">
        <h1 className="font-display text-2xl font-bold">Sign in</h1>
        <p className="mt-2 text-sm text-muted">Private practice tests for two. Enter your email; there is no password.</p>

        <form action={signIn} className="mt-6 flex flex-col gap-4">
          <input type="hidden" name="next" value={next ?? "/"} />
          <label className="flex flex-col gap-1.5 text-sm text-muted">
            Email
            <input
              type="email"
              name="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              className="min-h-11 rounded-lg border border-muted-2 px-3 text-base font-medium text-ink outline-none focus:border-primary focus:ring-2 focus:ring-primary-soft"
            />
          </label>
          {error ? (
            <div className="rounded-lg bg-wrong-soft px-4 py-3 text-sm font-medium text-wrong">
              {messages[error] ?? "Something went wrong."}
            </div>
          ) : null}
          <button type="submit" className="min-h-12 rounded-lg bg-primary text-base font-bold text-white hover:bg-primary-deep">
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}
