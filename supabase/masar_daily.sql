-- The main website answers whether a student has applications (true/false).
alter table masar_checks add column if not exists has_applications boolean;
grant select, insert, update, delete on masar_checks to service_role;

-- For the daily check: visible students not checked since p_before, longest ago
-- first, so a run that stops early is continued by the next one.
create or replace function students_due_masar_check(p_before timestamptz, p_limit int)
returns table (id uuid, phone text, phone2 text)
language sql stable security invoker
as $$
  select s.id, s.phone, s.phone2
  from students s
  left join masar_checks m on m.student_id = s.id
  where s.masar_hidden_at is null
    and (m.checked_at is null or m.checked_at < p_before)
    and (
      regexp_replace(coalesce(s.phone, ''), '\D', '', 'g') ~ '^((00)?(965)?|0)[0-9]{8}$'
      or regexp_replace(coalesce(s.phone2, ''), '\D', '', 'g') ~ '^((00)?(965)?|0)[0-9]{8}$'
    )
  order by m.checked_at asc nulls first, s.id
  limit p_limit;
$$;
revoke all on function students_due_masar_check from public, anon, authenticated;
grant execute on function students_due_masar_check to service_role;
