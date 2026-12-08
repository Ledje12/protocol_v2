-- =========================================================
-- Cartes scellées : jamais deux tours de suite (08/12/2026)
--
-- La première carte scellée peut sortir après son tour prévu (pas
-- d'action possible, tour d'un vote, d'une envie, d'une carte perso).
-- Si elle glissait jusqu'à la fin de la première moitié, la seconde,
-- prévue au tout début de la seconde moitié, tombait au tour suivant :
-- deux cartes scellées d'affilée (vu par le test de la base, au hasard
-- d'une partie). La partie retient désormais le tour de la dernière
-- carte scellée, et la suivante attend au moins un tour de plus.
-- Migration rejouable.
-- =========================================================

alter table public.games
  add column if not exists sealed_last_turn integer;


-- 1. LE TOUR DE LA DERNIÈRE CARTE SCELLÉE EST RETENU

create or replace function public.protocol_sealed_on_game_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_next text;
  v_refuse text;
begin
  if tg_op = 'INSERT' then
    new.sealed_enabled := public.protocol_sealed_setting(new.couple_id);
    new.sealed_status := null;
    new.sealed_last_turn := null;
    new.alternative_used := false;
    return new;
  end if;

  -- revanche : tout repart de zéro
  if old.status = 'finished' and new.status is distinct from 'finished' then
    new.sealed_enabled := public.protocol_sealed_setting(new.couple_id);
    new.sealed_status := null;
    new.sealed_used_p1 := 0;
    new.sealed_used_p2 := 0;
    new.sealed_accepted := 0;
    new.sealed_last_turn := null;
    new.alternative_used := false;
    return new;
  end if;

  if new.current_card_id is not distinct from old.current_card_id
     and new.current_custom_card_id is not distinct from old.current_custom_card_id
     and new.turn_no is not distinct from old.turn_no then
    return new;
  end if;

  v_next := nullif(current_setting('protocol.sealed_next', true), '');
  v_refuse := nullif(current_setting('protocol.sealed_refuse', true), '');

  if old.sealed_status = 'pending' and v_refuse is null and new.status = 'playing' then
    raise exception 'Sealed card must be accepted or refused first';
  end if;

  if new.turn_no is not distinct from old.turn_no and new.status = 'playing' then
    if old.sealed_status = 'accepted' then
      raise exception 'Sealed card cannot be changed';
    end if;
    -- autre proposition : une seule par tour (un refus de scellée compte)
    if old.alternative_used and v_refuse is null then
      raise exception 'Only one alternative per turn';
    end if;
    new.alternative_used := true;
  else
    new.alternative_used := false;
  end if;

  perform set_config('protocol.sealed_refuse', '', true);

  if v_next = '1' and new.status = 'playing' then
    perform set_config('protocol.sealed_next', '', true);
    new.sealed_status := 'pending';
    new.sealed_last_turn := new.turn_no;
    if new.active_player = 1 then
      new.sealed_used_p1 := new.sealed_used_p1 + 1;
    else
      new.sealed_used_p2 := new.sealed_used_p2 + 1;
    end if;
  else
    new.sealed_status := null;
  end if;

  return new;
end;
$$;

revoke all on function public.protocol_sealed_on_game_change() from public, anon, authenticated;


-- 2. LE RELAIS ATTEND UN TOUR DE PLUS APRÈS UNE CARTE SCELLÉE

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef(
    'public.protocol_select_card_v2_unified(uuid, integer, integer, text)'::regprocedure
  );

  if position('sealed_last_turn' in v_def) > 0 then
    return;
  end if;

  v_new := regexp_replace(
    v_def,
    'and\s+v_game\.sealed_used_p1\s*\+\s*v_game\.sealed_used_p2\s*<\s*2',
    'and v_game.sealed_used_p1 + v_game.sealed_used_p2 < 2
     -- jamais deux cartes scellées d''affilée
     and (v_game.sealed_last_turn is null or p_next_turn >= v_game.sealed_last_turn + 2)'
  );

  if v_new = v_def then
    raise exception 'protocol_select_card_v2_unified : condition des cartes scellées introuvable';
  end if;

  execute v_new;
end;
$$;

revoke all on function public.protocol_select_card_v2_unified(uuid, integer, integer, text) from public, anon, authenticated;
