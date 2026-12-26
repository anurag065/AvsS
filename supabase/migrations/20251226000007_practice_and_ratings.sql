-- Practice attempts: a shuffled set of the user's own wrong questions drawn across papers.
-- They have mode 'practice', no test_id, and the questions in play order in question_ids.
alter table public.attempts alter column test_id drop not null;
alter table public.attempts drop constraint if exists attempts_mode_check;
alter table public.attempts
  add constraint attempts_mode_check check (mode in ('full', 'wrong_only', 'practice'));
alter table public.attempts
  add constraint attempts_practice_has_no_test check ((mode = 'practice') = (test_id is null));
create unique index if not exists attempts_practice_no_idx
  on public.attempts (user_id, attempt_no) where mode = 'practice';

-- How difficult a paper felt to a user, 1 (easy) to 10 (hardest), asked after an attempt ends.
create table public.test_ratings (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  test_id    uuid not null references public.tests(id) on delete cascade,
  difficulty smallint not null check (difficulty between 1 and 10),
  updated_at timestamptz not null default now(),
  primary key (user_id, test_id)
);
alter table public.test_ratings enable row level security;
create policy "test_ratings: owner" on public.test_ratings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
