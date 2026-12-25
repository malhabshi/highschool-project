-- كم نسبة الطالب بالكورس الأول (0-100, null = not answered)
alter table students add column if not exists first_course_grade numeric(5,2)
  check (first_course_grade between 0 and 100);
notify pgrst, 'reload schema';
