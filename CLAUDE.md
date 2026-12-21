# A vs S

Private web app for two people (Anurag, Shantam) to take timed UPSC-prelims-style tests built from
coaching test PDFs. Next.js 16 (App Router, TypeScript, Tailwind v4) on Vercel; Supabase (Postgres,
magic-link auth, private storage); Anthropic API (`claude-sonnet-5-6`) from server code only.

## Hard rules

1. Everything shown to the user comes from the PDFs. Claude transcribes; it never writes, summarises,
   corrects or fills gaps. A field missing in the PDF stays null.
2. Claude is called only when a new paper is parsed. Never during a test, scoring or review.
3. Scoring and analytics are plain code.
4. English only. From a bilingual PDF take only the English text.
5. No comparison between the two users. Attempts, responses and notes are private to their owner.
6. Only allow-listed emails (`ALLOWED_EMAILS`) can sign in.
7. `correct_option` and `explanation` never reach the client while an attempt is in progress. The
   client reads `questions_safe`; full `questions` rows are read on the server with the service role.

## Layout

- `supabase/migrations/*.sql` — schema, RLS, storage bucket. Apply with `pnpm migrate`
  (needs `SUPABASE_DB_URL`) or through the Supabase SQL editor.
- `src/proxy.ts` — auth gate (session refresh, redirect to /login, allow-list eject).
- `src/lib/supabase/{server,client,admin}.ts` — session client, browser client, service-role client.
- `src/lib/auth/` — allow-list parsing (`email:Name,...`) and `requireUser()`.
- `src/app/(app)/` — signed-in pages with the app header (Home, New test, Start, Result, correction page).
- `src/app/(test)/attempts/[id]/` — the test screen, no app header: `TestRunner` (client) autosaves through
  server actions; the page auto-submits an expired timer. Result lives at `(app)/attempts/[id]/result`.
- `src/lib/db/attempt.ts` loads an attempt under RLS from `questions_safe`; `src/lib/attempts/submit.ts`
  scores it with the service role. Figures are cut from the solutions PDF, so `/api/tests/[id]/figure`
  refuses while the caller has an open attempt.
- `questions_safe` must stay `security_invoker = off` (migration 03): Supabase forces it on for new views.
- `samples/` — Forum IAS test 421101 PDFs used for the Phase 2 acceptance test (git-ignored).

## Conventions

- Design tokens live in `src/app/globals.css` (`@theme`): ground, line, ink, muted, primary, review
  (orange), correct (green), wrong (red). Headings and numbers use `font-display` (Space Grotesk).
- Server components fetch data; client components only where interaction needs it.
- Secrets (`ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`) are server-only.
  Never import `src/lib/supabase/admin.ts` from a client component.
- Work is delivered in phases; stop after each phase for review.
