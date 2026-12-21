-- A vs S - initial schema
-- Shared paper data (coachings, tests, questions) is written only by the server (service role).
-- Attempt data (attempts, responses, question_notes) is private to its owner.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  email        text not null unique,
  created_at   timestamptz not null default now()
);

-- Create the profile row the moment Supabase Auth creates the user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    lower(new.email),
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill for users that signed in before this migration ran.
insert into public.profiles (id, email, display_name)
select
  u.id,
  lower(u.email),
  coalesce(nullif(u.raw_user_meta_data ->> 'display_name', ''), split_part(u.email, '@', 1))
from auth.users u
where u.email is not null
on conflict (id) do nothing;

-- --------------------------------------------------------------- coachings
create table public.coachings (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  slug       text not null unique,
  created_at timestamptz not null default now()
);

insert into public.coachings (name, slug) values
  ('Forum IAS', 'forum-ias'),
  ('Vision IAS', 'vision-ias'),
  ('Vajiram & Ravi', 'vajiram-ravi');

-- ------------------------------------------------------------------- tests
create table public.tests (
  id              uuid primary key default gen_random_uuid(),
  coaching_id     uuid not null references public.coachings(id),
  code            text not null,
  title           text,
  subject         text,
  total_questions int,
  default_minutes int,
  marks_correct   numeric(5,2) not null default 2,
  marks_wrong     numeric(5,2) not null default 0.66,
  status          text not null default 'parsing'
                  check (status in ('parsing', 'ready', 'needs_check', 'failed')),
  qp_pdf_path     text,
  sol_pdf_path    text,
  parse_progress  jsonb,                       -- resumable parsing state (batches done, errors)
  created_by      uuid references public.profiles(id),
  created_at      timestamptz not null default now(),
  unique (coaching_id, code)
);

-- --------------------------------------------------------------- questions
create table public.questions (
  id             uuid primary key default gen_random_uuid(),
  test_id        uuid not null references public.tests(id) on delete cascade,
  number         int not null,
  body           text not null,
  options        jsonb not null,               -- {"a": "...", "b": "...", "c": "...", "d": "..."}
  correct_option char(1) check (correct_option in ('a', 'b', 'c', 'd')),
  explanation    text,
  subject        text,
  topic          text,
  source         text,                         -- e.g. "UPSC CSE Pre 2018"
  sources        text,                         -- the "Source:" lines as printed
  sol_page       int,
  figures        jsonb,                        -- [{"path": "...", "page": 5, "bbox": [..]}]
  verified       boolean not null default false,
  verify_errors  jsonb,                        -- why verification failed, for the "needs check" flag
  unique (test_id, number)
);

create index questions_test_idx on public.questions (test_id, number);

-- The client never sees correct_option or explanation through this view.
create view public.questions_safe
  with (security_invoker = false) as
  select id, test_id, number, body, options, figures, verified, subject, topic
  from public.questions;

-- ---------------------------------------------------------------- attempts
create table public.attempts (
  id                uuid primary key default gen_random_uuid(),
  test_id           uuid not null references public.tests(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  attempt_no        int not null,
  mode              text not null default 'full' check (mode in ('full', 'wrong_only')),
  timer_minutes     int,                       -- null = no timer
  marks_correct     numeric(5,2) not null,     -- copied at start
  marks_wrong       numeric(5,2) not null,     -- copied at start
  ask_confidence    boolean not null default true,
  status            text not null default 'in_progress'
                    check (status in ('in_progress', 'submitted')),
  started_at        timestamptz not null default now(),
  submitted_at      timestamptz,
  time_used_seconds int,
  correct_count     int,
  wrong_count       int,
  skipped_count     int,
  score             numeric(6,2),
  unique (test_id, user_id, attempt_no)
);

create index attempts_user_idx on public.attempts (user_id, test_id);

-- --------------------------------------------------------------- responses
create table public.responses (
  id                 uuid primary key default gen_random_uuid(),
  attempt_id         uuid not null references public.attempts(id) on delete cascade,
  question_id        uuid not null references public.questions(id) on delete cascade,
  selected_option    char(1) check (selected_option in ('a', 'b', 'c', 'd')),
  is_correct         boolean,
  confidence         smallint check (confidence in (100, 75, 50, 0)),
  marked_for_review  boolean not null default false,
  time_spent_seconds int not null default 0,
  updated_at         timestamptz not null default now(),
  unique (attempt_id, question_id)
);

create index responses_attempt_idx on public.responses (attempt_id);

-- ---------------------------------------------------------- question_notes
create table public.question_notes (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  note        text,
  revised_at  timestamptz,
  updated_at  timestamptz not null default now(),
  primary key (user_id, question_id)
);

-- -------------------------------------------------------------------- RLS
alter table public.profiles       enable row level security;
alter table public.coachings      enable row level security;
alter table public.tests          enable row level security;
alter table public.questions      enable row level security;
alter table public.attempts       enable row level security;
alter table public.responses      enable row level security;
alter table public.question_notes enable row level security;

-- Shared, read-only for signed-in users. No insert/update policies: only the service role writes.
create policy "profiles: signed-in read"  on public.profiles  for select to authenticated using (true);
create policy "coachings: signed-in read" on public.coachings for select to authenticated using (true);
create policy "tests: signed-in read"     on public.tests     for select to authenticated using (true);
-- questions: no policy for authenticated. Full rows are read on the server only; the client uses questions_safe.
grant select on public.questions_safe to authenticated;

-- Owner-only.
create policy "attempts: owner" on public.attempts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "responses: owner" on public.responses
  for all to authenticated
  using (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.attempts a where a.id = attempt_id and a.user_id = (select auth.uid())));

create policy "question_notes: owner" on public.question_notes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
