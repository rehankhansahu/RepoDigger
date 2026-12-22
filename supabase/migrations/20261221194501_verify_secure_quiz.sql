-- Read-only verification queries to run in Supabase SQL Editor after migration
select tablename, policyname, cmd, roles
from pg_policies
where tablename in ('shared_quizzes', 'quiz_attempts')
order by 1, 3;

select proname, pg_get_function_identity_arguments(oid) as args
from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in (
    'get_student_quiz',
    'get_assigned_quizzes_for_student',
    'start_attempt',
    'submit_answer',
    'finish_attempt',
    'report_cheating_violation'
  )
order by proname;
