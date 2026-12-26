# A vs S

Private web app for two people (Anurag, Shantam) to take timed UPSC-prelims-style tests built from
coaching test PDFs. Next.js 16 (App Router, TypeScript, Tailwind v4) on Vercel; Supabase (Postgres,
magic-link auth, private storage); Anthropic API (`claude-sonnet-5-6`) from server code only.

## Hard rules

1. Everything shown to the user comes from the PDFs. Code reads question text, options, the answer
   letter and tags from the PDF text layer; solutions are shown as image crops of the answer PDF.
   Claude never writes question, option, answer or explanation text. A field missing in the PDF
   stays null.
2. Claude is off by default. With `PARSER_FALLBACK=claude` it may be asked, only while a new paper
   is parsed and only when a text layer is missing or the code finds too few questions, for page
   numbers and positions. Never text, never during a test, scoring or review. Every call is logged
   with its cost in `tests.parse_progress.fallback`.
3. Scoring and analytics are plain code.
4. English only. From a bilingual PDF take only the English text.
5. Responses, notes and question-level results are private to their owner. The one cross-user view
   is the Compare tab in Analytics: both users' whole-paper figures (score, right/wrong/skipped counts,
   time used, attempt count, felt difficulty), nothing finer, loaded on the server with the service
   role in `src/lib/db/compare.ts`.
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
- `src/lib/pdf/layout.ts` — code parser: lines, columns, header/footer bands, question and solution
  entries with crop rectangles. `src/lib/pdf/render.ts` renders pages (pdfjs + @napi-rs/canvas) and
  cuts WebP crops. `src/lib/parse/pipeline.ts` stores them under `tests/<coaching>/<code>/{questions,solutions}/`
  in `questions.question_image` / `questions.solution_images`. `explanation` and `figures` are unused.
- `src/lib/db/attempt.ts` loads an attempt under RLS from `questions_safe`; `src/lib/attempts/submit.ts`
  scores it with the service role. `/api/tests/[id]/image` serves crops; solution crops are refused
  while the caller has an open attempt. `/tests/[id]/review` shows the solution images.
- `/api/tests/[id]/parse` runs every pending batch in one request (`runBatches`, ~230 s budget) and the
  checks after the last, so a paper goes from `parsing` straight to `ready`/`needs_check`. A paper is
  never attemptable half built: Home lists unfinished ones under "Being built" with Finish (`BuildResume`)
  and Discard (`discardTest`: row, PDFs and crops). `pnpm exec tsx scripts/delete-test.ts <code>` does the same.
- `pnpm parse-probe` runs the parser on `samples/` without a database and writes crops to a folder.
- Phase 4 pages, all over the user's own data: `/review` (Mistakes: wrong in the latest full attempt per
  paper, with private notes and a revised flag in `question_notes`), `/tests/[id]/attempts` (history and
  question grid), `/analytics`. Loaders live in `src/lib/db/{mistakes,history,analytics,notes}.ts`; charts
  are inline SVG in `src/components/charts.tsx`. A wrong-only reattempt stores its subset in
  `attempts.question_ids` (migration 06) and is excluded from latest/best/average figures.
- Practice attempts (migration 07): `mode = 'practice'`, `test_id` null, the shuffled question ids in
  `attempts.question_ids` in play order. Started from `/review` (`startPractice`), drawn from the user's
  unrevised mistakes; numbered 1..n on screen. While one is open its questions' answers and solution
  crops are hidden everywhere (`openPracticeQuestionIds`). Excluded from per-paper figures.
- `test_ratings` (migration 07): how hard a paper felt, 1-10 per user and paper, asked on the result page.
- Enabled coachings are a config map in `src/lib/coachings.ts`; the upload routes enforce it.
- `questions_safe` must stay `security_invoker = off` (migration 03): Supabase forces it on for new views.
- `samples/` — Forum IAS test 421101 PDFs used for the Phase 2 acceptance test (git-ignored).

## Conventions

- Design tokens live in `src/app/globals.css` (`@theme`): ground, surface (cards), line, ink, muted,
  primary, review (orange), correct (green), wrong (red). Headings and numbers use `font-display`
  (Space Grotesk). Dark mode overrides the same tokens under `html[data-theme="dark"]`; use tokens, never
  `bg-white`. `ink-muted` is for labels on an ink background. `ThemeToggle` sets `data-theme`
  (inline script in `layout.tsx` applies the saved choice before paint).
- Server components fetch data; client components only where interaction needs it.
- Secrets (`ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`) are server-only.
  Never import `src/lib/supabase/admin.ts` from a client component.
- Work is delivered in phases; stop after each phase for review.
