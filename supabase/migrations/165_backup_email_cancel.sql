-- 165: "Keep <old backup>": drop a backup-email change that's waiting for its
-- code. The confirmed backup stays; the sends already counted stay counted
-- (recovery_sends isn't touched), so start → cancel → start can't dodge limits.
create or replace function public.backup_email_cancel(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.backup_emails
    set pending_email = null, code_hash = null, code_expires = null, code_tries = 0, updated_at = now()
    where user_id = p_user;
  delete from public.backup_emails where user_id = p_user and email is null;
$$;

revoke execute on function public.backup_email_cancel(uuid) from public, anon, authenticated;
grant execute on function public.backup_email_cancel(uuid) to service_role;
