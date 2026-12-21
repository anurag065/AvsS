import type { Metadata } from "next";
import { sendMagicLink } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

const messages: Record<string, string> = {
  "not-allowed": "That email is not on the list for this app.",
  "send-failed": "The sign-in email could not be sent. Try again in a minute.",
  "link-invalid": "That sign-in link has expired or was already used. Request a new one.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string; error?: string; next?: string }>;
}) {
  const { sent, error, next } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-16">
      <div className="mb-8 flex items-baseline gap-1.5 font-display text-3xl font-bold">
        <span className="text-primary">A</span>
        <span className="text-base text-muted">vs</span>
        <span className="text-review">S</span>
      </div>

      <div className="rounded-2xl border border-line bg-white p-7">
        <h1 className="font-display text-2xl font-bold">Sign in</h1>
        <p className="mt-2 text-sm text-muted">
          Private practice tests for two. We email you a link; there is no password.
        </p>

        {sent ? (
          <div className="mt-6 rounded-lg bg-correct-soft p-4 text-sm leading-relaxed">
            <div className="font-semibold text-correct">Check your inbox</div>
            A sign-in link was sent to <span className="font-semibold">{sent}</span>. Open it on this
            device to continue.
          </div>
        ) : (
          <form action={sendMagicLink} className="mt-6 flex flex-col gap-4">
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
            <button
              type="submit"
              className="min-h-12 rounded-lg bg-primary text-base font-bold text-white hover:bg-primary-deep"
            >
              Email me a sign-in link
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
