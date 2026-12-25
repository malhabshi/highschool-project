-- What the main Masar website says about each student. Its own table (not in
-- realtime) so checking 19,000 students doesn't refresh everyone's screen.
create table if not exists masar_checks (
  student_id uuid primary key references students(id) on delete cascade,
  status text not null check (status in ('open', 'closed', 'none')),
  masar_student_id text,
  checked_at timestamptz not null default now()
);
-- How many applications the student has there (null = not told).
alter table masar_checks add column if not exists applications int;
-- The staff member who pressed "Send to Masar".
alter table students add column if not exists sent_to_masar_by text;
alter table masar_checks enable row level security;
drop policy if exists "staff read" on masar_checks;
create policy "staff read" on masar_checks for select to authenticated using (true);
-- Admins record any result; other staff only for students assigned to them.
drop policy if exists "record result" on masar_checks;
create policy "record result" on masar_checks for all to authenticated
  using (
    exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
    or exists (select 1 from students s where s.id = student_id and s.assigned_to = auth.uid())
  )
  with check (
    exists (select 1 from profiles p where p.id = auth.uid() and p.role = 'admin')
    or exists (select 1 from students s where s.id = student_id and s.assigned_to = auth.uid())
  );
grant select, insert, update, delete on masar_checks to authenticated;
