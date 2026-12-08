-- Pin an empty search_path on six helper functions the Supabase security
-- advisor flagged. Every reference in their bodies is a pg_catalog built-in
-- or already schema-qualified (public.account_ms), so behavior is unchanged.
-- Already applied to the live database as pin_search_path_helper_functions.
-- Safe to run again.
alter function public.account_ms(timestamp with time zone) set search_path = '';
alter function public.account_from_ms(bigint) set search_path = '';
alter function public.account_workout_json(public.account_workouts) set search_path = '';
alter function public.invite_role(public.profiles) set search_path = '';
alter function public.invite_cap(text) set search_path = '';
alter function public.invite_norm(text) set search_path = '';
