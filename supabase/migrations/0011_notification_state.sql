-- =============================================================================
-- 0011_notification_state.sql
-- Reading a notice is one thing; marking it read and putting it away are two
-- more, and 0003 granted neither. `notices_read` covered select and
-- `notices_write` covered insert, so every update and every delete was refused
-- by row level security for all roles — "mark as read" and the bin icon failed
-- in live mode while the demo store, which has no policies, allowed both. The
-- dashboard therefore behaved differently depending on which mode it ran in.
--
-- These policies give a person the notices addressed to them and the notices
-- addressed to their role, give the office all of them, and nothing wider. The
-- column grant means the only thing any of them can change is the read state:
-- a role-wide notice cannot be retitled by the people who read it.
-- =============================================================================

drop policy if exists notices_own_update on public.notifications;
create policy notices_own_update on public.notifications for update to authenticated
  using (
    user_id = auth.uid()
    or (audience is not null and audience::text = public.current_role_name())
    or public.is_admin()
  )
  with check (
    user_id = auth.uid()
    or (audience is not null and audience::text = public.current_role_name())
    or public.is_admin()
  );

drop policy if exists notices_own_delete on public.notifications;
create policy notices_own_delete on public.notifications for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Read state is the only column a reader may write.
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
