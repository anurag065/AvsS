-- Private bucket for question/solution PDFs and cropped figures.
-- No storage policies: only the server (service role) reads and writes; the app serves signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('papers', 'papers', false, 52428800, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;
