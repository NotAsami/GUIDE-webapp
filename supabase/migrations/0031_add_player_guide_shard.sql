-- G.U.I.D.E. Codex — a new player arrives with the G.U.I.D.E. shard.
-- Apply via Supabase SQL editor (Dashboard → SQL Editor → paste → Run).
--
-- 0030's `add_player` left `shards` empty, and the console cannot install the
-- locked `guide` shard, so only SQL could give a player one. Same function,
-- plus that slot.

create or replace function add_player(p_email text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_name  text := btrim(coalesce(p_name, ''));
  v_taken text;
  v_id    uuid;
begin
  if not exists (select 1 from dm_users where user_id = auth.uid()) then
    return jsonb_build_object('ok', false, 'reason', 'not_dm');
  end if;
  if v_name = '' then
    return jsonb_build_object('ok', false, 'reason', 'no_name');
  end if;

  select id into v_owner from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'reason', 'no_account');
  end if;

  select name into v_taken from characters where owner = v_owner limit 1;
  if v_taken is not null then
    return jsonb_build_object('ok', false, 'reason', 'has_character', 'name', v_taken);
  end if;

  insert into characters (owner, name, identity, sheet)
  values (
    v_owner,
    v_name,
    jsonb_build_object('level', 1),
    jsonb_build_object(
      'abilities', jsonb_build_object('str', 10, 'dex', 10, 'con', 10, 'int', 10, 'wis', 10, 'cha', 10),
      'hp', jsonb_build_object('current', 0, 'max', 0, 'temp', 0),
      'proficiencyBonus', 2,
      'speed', 30,
      'coins', jsonb_build_object('gold', 0, 'silver', 0, 'copper', 0)
    )
  )
  returning id into v_id;

  -- Slot 1 is the G.U.I.D.E. shard: locked, core node attuned (cost 0). Skipped
  -- on an install that has no `guide` tree yet.
  if exists (select 1 from shard_tree_catalog where id = 'guide') then
    update characters
       set shards = '{"slot1": {"shardId": "guide", "locked": true, "earned": 0, "attuned": ["core"]}}'::jsonb
     where id = v_id;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function add_player(text, text) from public, anon;
grant execute on function add_player(text, text) to authenticated;
