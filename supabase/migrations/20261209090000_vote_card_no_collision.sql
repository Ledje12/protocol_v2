-- =========================================================
-- Carte « Oui / Non » : la carte du tour où le vote s'ouvre était
-- tirée sans tenir compte des cinq cartes soumises au vote. Si le
-- hasard tombait sur l'une d'elles et qu'elle devenait l'envie
-- commune, elle était déjà jouée : l'envie ne sortait jamais.
-- Le tirage de ce tour écarte désormais les cinq cartes du vote.
-- Migration rejouable sans risque.
-- =========================================================

create or replace function public.protocol_select_card_v2_unified(
  p_game_id uuid,
  p_next_player integer,
  p_next_turn integer,
  p_forced_type text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_game public.games%rowtype;
  v_new_turn boolean;
  v_pick jsonb;
  v_opened boolean := false;
  v_card jsonb;
  v_sealed jsonb;
  v_try integer;
begin
  select * into v_game from public.games where id = p_game_id;
  v_new_turn := v_game.id is not null and p_next_turn > coalesce(v_game.turn_no, 0);

  if v_new_turn and p_forced_type is null and v_game.status = 'playing' then

    -- l'envie commune, au tour de son joueur
    if v_game.vote_result = 'match'
       and v_game.vote_played_turn is null
       and v_game.vote_for_player = p_next_player
       and p_next_turn >= v_game.vote_play_turn then
      select jsonb_build_object(
        'card_source', 'official',
        'source_id', c.source_id,
        'official_card_id', c.official_card_id,
        'custom_card_id', null,
        'type', c.type,
        'intensity', c.intensity,
        'timer_seconds', c.timer_seconds
      )
      into v_pick
      from public.protocol_playable_cards c
      where c.card_source = 'official'
        and c.official_card_id = v_game.vote_card_id
        and not exists (
          select 1 from public.game_card_history h
          where h.game_id = p_game_id
            and h.card_source = 'official'
            and h.card_id = v_game.vote_card_id
        )
      limit 1;

      if v_pick is not null then
        perform set_config('protocol.vote_pick', '1', true);
        return v_pick;
      end if;
    end if;

    -- un vote s'ouvre (deux par partie, pas avec un thème choisi en
    -- attente ; le second une fois l'envie du premier jouée)
    if v_game.vote_enabled
       and coalesce(v_game.vote_round, 0) < 2
       and (v_game.vote_status is null
            or (v_game.vote_status = 'done'
                and (v_game.vote_result = 'none' or v_game.vote_played_turn is not null)))
       and p_next_turn >= public.protocol_vote_turn_round(v_game, coalesce(v_game.vote_round, 0) + 1)
       and p_next_turn <= coalesce(v_game.target_turns, 20) - 3
       and coalesce(v_game.bonus_player_1 ->> 'desire_armed', '') = ''
       and coalesce(v_game.bonus_player_2 ->> 'desire_armed', '') = '' then
      if public.protocol_vote_prepare(v_game, p_next_player, p_next_turn) > 0 then
        perform set_config('protocol.vote_open', '1', true);
        v_opened := true;
      end if;
    end if;
  end if;

  v_card := public.protocol_select_card_v2_inner(p_game_id, p_next_player, p_next_turn, p_forced_type);

  -- le tour où le vote s'ouvre : la carte de ce tour ne doit pas être
  -- l'une des cinq soumises au vote, sinon l'envie commune, déjà
  -- jouée, ne pourrait plus sortir au tour suivant
  if v_opened then
    for v_try in 1..8 loop
      exit when v_card is null
        or v_card ->> 'card_source' <> 'official'
        or not exists (
          select 1 from public.protocol_game_votes v
          where v.game_id = p_game_id
            and v.card_id = (v_card ->> 'official_card_id')::bigint
        );
      v_card := public.protocol_select_card_v2_inner(p_game_id, p_next_player, p_next_turn, p_forced_type);
    end loop;
  end if;

  -- carte scellée : une par joueur, aux tours prévus pour la partie
  -- (une dans chaque moitié), jamais le tour d'un vote ni celui d'une
  -- envie, d'une carte perso ou d'un thème choisi
  if v_new_turn
     and p_forced_type is null
     and v_game.status = 'playing'
     and v_game.sealed_enabled
     and not v_opened
     and v_card is not null
     and v_card ->> 'card_source' = 'official'
     and coalesce(current_setting('protocol.desire_result', true), '') not like '%|ok|%'
     and p_next_turn < coalesce(v_game.target_turns, 20)
     and (case when p_next_player = 1 then v_game.sealed_used_p1 else v_game.sealed_used_p2 end) = 0
     and v_game.sealed_used_p1 + v_game.sealed_used_p2 < 2
     and p_next_turn >= (public.protocol_sealed_turns(v_game))[v_game.sealed_used_p1 + v_game.sealed_used_p2 + 1] then
    v_sealed := public.protocol_sealed_pick(v_game, p_next_player, p_next_turn);
    if v_sealed is not null then
      perform set_config('protocol.sealed_next', '1', true);
      return v_sealed;
    end if;
  end if;

  return v_card;
end;
$$;


revoke all on function public.protocol_select_card_v2_unified(uuid, integer, integer, text) from public, anon, authenticated;
