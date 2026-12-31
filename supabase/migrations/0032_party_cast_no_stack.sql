-- Casting the same spell on an ally twice replaces the effect instead of adding a second one.
create or replace function cast_party_effect(p_target uuid, p_heal int, p_effect jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_char   characters%rowtype;
  v_target characters%rowtype;
  v_hp_cur int;
  v_hp_max int;
  v_effect jsonb;
begin
  select * into v_char from characters where owner = auth.uid();
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_character');
  end if;

  select * into v_target from characters where id = p_target for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'target_not_found');
  end if;

  if p_heal is not null and p_heal > 0 then
    v_hp_cur := coalesce((v_target.sheet -> 'hp' ->> 'current')::int, 0);
    v_hp_max := coalesce((v_target.sheet -> 'hp' ->> 'max')::int, 0);
    v_hp_cur := least(v_hp_max, v_hp_cur + p_heal);
    update characters set sheet = jsonb_set(sheet, '{hp,current}', to_jsonb(v_hp_cur)) where id = p_target;
  end if;

  if p_effect is not null then
    -- ActiveEffect.effects is required (never optional — Equipment's
    -- summarizeEffects() reads straight off it) but spell-granted effects are
    -- flavor-only (ItemEffects doc: "descriptive effects... deliberately NOT
    -- modelled here"), so force it to {} here rather than trust the client
    -- to remember it every time.
    v_effect := p_effect
      || jsonb_build_object('id', gen_random_uuid()::text)
      || jsonb_build_object('source', v_char.name)
      || jsonb_build_object('at', (extract(epoch from now()) * 1000)::bigint)
      || jsonb_build_object('effects', coalesce(p_effect -> 'effects', '{}'::jsonb));
    update characters
      set resources = jsonb_set(
        coalesce(resources, '{}'::jsonb),
        '{activeEffects}',
        -- A spell does not stack with itself: a recast replaces the old effect.
        coalesce((select jsonb_agg(e) from jsonb_array_elements(resources -> 'activeEffects') e
                  where e ->> 'spellId' is null or e ->> 'spellId' is distinct from v_effect ->> 'spellId'), '[]'::jsonb)
          || jsonb_build_array(v_effect)
      )
      where id = p_target;
  end if;

  select * into v_target from characters where id = p_target;
  return jsonb_build_object(
    'ok', true,
    'target_name', v_target.name,
    'hp_current', (v_target.sheet -> 'hp' ->> 'current')::int,
    'hp_max', (v_target.sheet -> 'hp' ->> 'max')::int
  );
end;
$$;

