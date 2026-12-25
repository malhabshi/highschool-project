-- Link with the main Masar website.
alter table students add column if not exists masar_student_id text;        -- id on the main website
alter table students add column if not exists masar_hidden_at timestamptz;  -- hidden: already open on the main website
create index if not exists students_masar_hidden_idx on students (masar_hidden_at) where masar_hidden_at is not null;
notify pgrst, 'reload schema';
