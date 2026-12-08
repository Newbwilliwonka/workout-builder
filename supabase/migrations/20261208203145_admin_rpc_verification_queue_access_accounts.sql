-- Admin-only functions that return the same columns and rows as the views
-- public.verification_queue and public.access_accounts. The views join
-- auth.users to show emails, so the advisor flags them as security definer
-- views that expose auth.users. These functions replace them.
-- Additive only: the views stay in place until the app is switched over.
-- Already applied to the live database as
-- admin_rpc_verification_queue_access_accounts. Safe to run again.
create or replace function public.admin_verification_queue()
returns table (
  id uuid,
  user_id uuid,
  display_name text,
  email text,
  cert_body text,
  cert_number text,
  expires_on date,
  created_at timestamp with time zone
)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'not authorized';
  end if;
  return query
  select
    r.id,
    r.user_id,
    nullif(pg_catalog.btrim(p.display_name), ''),
    u.email::text,
    r.cert_body,
    r.cert_number,
    r.expires_on,
    r.created_at
  from public.verification_requests r
  join public.profiles p on p.id = r.user_id
  join auth.users u on u.id = r.user_id
  where r.status = 'pending';
end;
$fn$;

create or replace function public.admin_access_accounts()
returns table (
  id uuid,
  display_name text,
  email text,
  approved boolean,
  created_at timestamp with time zone
)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'not authorized';
  end if;
  return query
  select
    p.id,
    nullif(pg_catalog.btrim(p.display_name), ''),
    u.email::text,
    private.is_approved(p.id),
    p.created_at
  from public.profiles p
  join auth.users u on u.id = p.id;
end;
$fn$;

revoke all on function public.admin_verification_queue() from public, anon, service_role;
grant execute on function public.admin_verification_queue() to authenticated;
revoke all on function public.admin_access_accounts() from public, anon, service_role;
grant execute on function public.admin_access_accounts() to authenticated;
