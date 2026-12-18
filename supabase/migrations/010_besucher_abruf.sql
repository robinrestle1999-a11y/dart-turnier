-- 010: Besucher-Ansicht fragt Änderungen ab statt Echtzeit zu abonnieren
--  * matches.updated_at wird bei jeder Änderung automatisch gesetzt (auch bei direkten Updates)
--  * Wird eine Aufnahme gelöscht oder geändert (Rückgängig/Korrektur), gilt das Spiel als geändert,
--    damit Besucher die Aufnahmen dieses Spiels neu laden.
--  * Indizes für die Abfragen "seit Zeitpunkt X".

create or replace function public._touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists matches_touch on public.matches;
create trigger matches_touch before update on public.matches
  for each row execute function public._touch_updated_at();

create or replace function public._visit_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.matches set updated_at = now() where id = old.match_id;
  return null;
end $$;

drop trigger if exists visits_changed on public.visits;
create trigger visits_changed after delete or update on public.visits
  for each row execute function public._visit_changed();

revoke execute on function public._touch_updated_at() from public, anon, authenticated;
revoke execute on function public._visit_changed() from public, anon, authenticated;

create index if not exists matches_tid_updated on public.matches (tournament_id, updated_at);
create index if not exists visits_tid_created on public.visits (tournament_id, created_at);
