-- =========================================================
-- Calendrier de l'Avent : scellé pour tout le monde, admin compris
--   L'aperçu admin (toutes les cases lisibles avant leur jour, textes
--   et illustrations) ne vaut plus qu'en dehors de la saison, quand
--   le jour de l'Avent vaut 0 (avant le 1er décembre, ou après le
--   31). Du 1er au 31 décembre, un admin voit exactement ce que voit
--   n'importe quel couple : rien après le jour du jour (heure de Paris).
-- Migration rejouable sans risque.
-- =========================================================

create or replace function public.get_protocol_advent(p_preview boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_couple uuid := public.protocol_my_couple_id();
  v_year smallint := extract(year from now() at time zone 'Europe/Paris')::smallint;
  v_today smallint := public.protocol_advent_today();
  -- l'aperçu admin s'éteint pendant la saison
  v_preview boolean := coalesce(p_preview, false)
                       and v_today = 0
                       and public.protocol_is_admin();
  v_days jsonb;
begin
  if v_couple is null then
    raise exception 'No couple';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'day', d.day,
      'unlocked', d.day <= v_today or v_preview,
      'title', case when d.day <= v_today or v_preview then d.title end,
      'prompt', case when d.day <= v_today or v_preview then d.prompt end,
      'soft_title', case when d.day <= v_today or v_preview then d.soft_title end,
      'soft_prompt', case when d.day <= v_today or v_preview then d.soft_prompt end,
      'black_title', case when d.day <= v_today or v_preview then d.black_title end,
      'black_prompt', case when d.day <= v_today or v_preview then d.black_prompt end,
      'has_black', d.black_prompt is not null,
      'opened', p.opened_at is not null,
      'opened_by', p.opened_by,
      'done', p.done_at is not null,
      'done_variant', p.done_variant
    )
    || case when d.day <= v_today or v_preview then
         jsonb_build_object(
           'soft_lovense_toy', d.soft_lovense_toy,
           'lovense_toy', d.lovense_toy,
           'black_lovense_toy', d.black_lovense_toy
         )
       else '{}'::jsonb end
    order by d.day
  ), '[]'::jsonb)
  into v_days
  from public.protocol_advent_days d
  left join public.protocol_advent_progress p
    on p.couple_id = v_couple and p.year = v_year and p.day = d.day;

  return jsonb_build_object(
    'year', v_year,
    'today', v_today,
    'preview', v_preview,
    'days', v_days
  );
end;
$$;

revoke all on function public.get_protocol_advent(boolean) from public, anon;
grant execute on function public.get_protocol_advent(boolean) to authenticated;


-- illustrations : même règle, l'admin ne passe plus avant le jour
-- pendant la saison
drop policy if exists "protocol_advent_read" on storage.objects;
create policy "protocol_advent_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'protocol-advent'
    and (
      public.protocol_advent_image_day(name) <= public.protocol_advent_today()
      or (public.protocol_advent_today() = 0 and public.protocol_is_admin())
    )
  );
