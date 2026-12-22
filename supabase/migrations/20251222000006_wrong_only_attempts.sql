-- A wrong-only reattempt is limited to the questions the user got wrong last time. The subset is
-- fixed when the attempt starts so scoring and review stay stable even after later attempts.
alter table public.attempts
  add column if not exists question_ids uuid[];
