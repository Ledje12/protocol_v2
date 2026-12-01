-- =========================================================
-- Calendrier de l'Avent : une ancienne version de
-- set_protocol_advent (p_day, p_done, p_preview) traînait encore
-- en base à côté de la bonne (p_day, p_done, p_variant). Appelée
-- avec p_day seul (l'ouverture d'une case), l'API ne savait pas
-- laquelle choisir et refusait l'appel : aucune ouverture n'était
-- enregistrée. On supprime l'ancienne.
-- Migration rejouable sans risque.
-- =========================================================

drop function if exists public.set_protocol_advent(smallint, boolean, boolean);

-- contrôle : une seule version doit rester (p_day, p_done, p_variant)
select pg_get_function_identity_arguments(p.oid) as arguments
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = 'set_protocol_advent';
