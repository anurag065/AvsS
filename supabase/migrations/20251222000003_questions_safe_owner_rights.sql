-- questions_safe must run with its owner's rights, not the caller's.
-- Supabase sets security_invoker=on for every view created in public (the init migration asked for
-- false but the server overrode it), so signed-in users inherited the RLS of `questions`, which has
-- no policy for them, and the view came back empty. With owner rights the view bypasses that RLS and
-- exposes only its safe columns; `questions` itself stays closed to the client (rule 7).
alter view public.questions_safe set (security_invoker = off);

-- The view is a simple select, so Postgres makes it auto-updatable; nobody but the service role may
-- write through it, and anonymous visitors may not read paper content at all (rule 6).
revoke all on public.questions_safe from anon;
revoke insert, update, delete, truncate, references, trigger on public.questions_safe from authenticated;
grant select on public.questions_safe to authenticated;
