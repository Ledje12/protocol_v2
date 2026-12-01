-- =========================================================
-- Calendrier de l'Avent : l'ouverture de chacun, séparément
--   protocol_advent_progress ne retient que la première ouverture
--   du couple. protocol_advent_opens garde celle de chaque personne
--   (une ligne par personne et par case), et la progression retient
--   aussi qui a coché « Défi relevé » (done_by).
--   Rien de neuf n'est montré dans l'app : simple suivi, lisible
--   depuis l'éditeur SQL.
-- Migration rejouable sans risque.
-- =========================================================

create table if not exists public.protocol_advent_opens (
  couple_id uuid not null,
  year smallint not null,
  day smallint not null check (day between 0 and 24),
  user_id uuid not null,
  opened_at timestamptz not null default now(),
  primary key (couple_id, year, day, user_id)
);

-- aucune politique, aucun droit : accès par les fonctions seulement
alter table public.protocol_advent_opens enable row level security;
revoke all on public.protocol_advent_opens from anon, authenticated;

alter table public.protocol_advent_progress
  add column if not exists done_by uuid;

-- reprise : les ouvertures déjà enregistrées
insert into public.protocol_advent_opens (couple_id, year, day, user_id, opened_at)
select couple_id, year, day, opened_by, opened_at
from public.protocol_advent_progress
where opened_by is not null and opened_at is not null
on conflict do nothing;


create or replace function public.set_protocol_advent(
  p_day smallint,
  p_done boolean default null,
  p_variant text default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_couple uuid := public.protocol_my_couple_id();
  v_year smallint := extract(year from now() at time zone 'Europe/Paris')::smallint;
begin
  if v_couple is null then
    raise exception 'No couple';
  end if;

  if p_day is null or p_day not between 0 and 24 then
    raise exception 'Invalid day';
  end if;

  if p_day > public.protocol_advent_today() then
    raise exception 'Not yet';
  end if;

  if p_variant is not null and p_variant not in ('soft', 'bold', 'black') then
    raise exception 'Invalid variant';
  end if;

  insert into public.protocol_advent_progress (couple_id, year, day, opened_at, opened_by)
  values (v_couple, v_year, p_day, now(), auth.uid())
  on conflict (couple_id, year, day) do nothing;

  -- l'ouverture de cette personne (la première seulement)
  insert into public.protocol_advent_opens (couple_id, year, day, user_id)
  values (v_couple, v_year, p_day, auth.uid())
  on conflict do nothing;

  if p_done is not null then
    update public.protocol_advent_progress
       set done_at = case when p_done then now() end,
           done_variant = case when p_done then coalesce(p_variant, 'bold') end,
           done_by = case when p_done then auth.uid() end
     where couple_id = v_couple and year = v_year and day = p_day;
  end if;
end;
$$;

revoke all on function public.set_protocol_advent(smallint, boolean, text) from public, anon;
grant execute on function public.set_protocol_advent(smallint, boolean, text) to authenticated;
