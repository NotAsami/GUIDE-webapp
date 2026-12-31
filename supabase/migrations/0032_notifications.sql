-- ── 0032: notifications — the history of what the DM sent each character ──
-- The toast is still a broadcast (lib/voice.ts); this is the record behind it,
-- so a player who was away can read what they missed.

create table if not exists notifications (
  id            uuid primary key default gen_random_uuid(),
  character_id  uuid not null references characters (id) on delete cascade,
  -- The VoiceMsg as broadcast (lib/voice.ts).
  payload       jsonb not null,
  created_at    timestamptz not null default now(),
  read_at       timestamptz
);
create index if not exists notifications_by_character on notifications (character_id, created_at desc);

alter table notifications enable row level security;

drop policy if exists dm_notifications on notifications;
create policy dm_notifications on notifications
  for all
  using      (exists (select 1 from dm_users where user_id = auth.uid()))
  with check (exists (select 1 from dm_users where user_id = auth.uid()));

drop policy if exists player_read_notifications on notifications;
create policy player_read_notifications on notifications
  for select
  using (exists (select 1 from characters c where c.owner = auth.uid() and c.id = notifications.character_id));

drop policy if exists player_mark_notifications on notifications;
create policy player_mark_notifications on notifications
  for update
  using      (exists (select 1 from characters c where c.owner = auth.uid() and c.id = notifications.character_id))
  with check (exists (select 1 from characters c where c.owner = auth.uid() and c.id = notifications.character_id));

-- Marking as read is the only change anyone signed in may make to a row.
revoke all on notifications from anon;
revoke update on notifications from authenticated;
grant update (read_at) on notifications to authenticated;
