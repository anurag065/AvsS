-- Papers are now read by code from the PDF text layer, and solutions are stored as cropped images
-- of the answer PDF instead of transcribed text.
--   solution_images: [{"path": "...", "page": 12, "width": 1600, "height": 900}, ...] in reading order
--   question_image:  same shape, the question as printed in the question paper (1 crop, or 2 when a
--                    question runs over a column or page)
-- The explanation and figures columns stay for now but are no longer written or shown.
alter table public.questions
  add column if not exists solution_images jsonb,
  add column if not exists question_image jsonb;

-- The question image is safe for the client (question paper only); solution images are not.
create or replace view public.questions_safe
  with (security_invoker = off) as
  select id, test_id, number, body, options, figures, verified, subject, topic, question_image
  from public.questions;

-- Supabase re-applies security_invoker=on to a replaced view; put the grants and owner rights back.
alter view public.questions_safe set (security_invoker = off);
revoke all on public.questions_safe from anon;
revoke insert, update, delete, truncate, references, trigger on public.questions_safe from authenticated;
grant select on public.questions_safe to authenticated;
