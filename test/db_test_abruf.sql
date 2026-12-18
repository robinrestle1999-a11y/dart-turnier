-- 010: updated_at wird gesetzt, Rücknahme/Korrektur einer Aufnahme markiert das Spiel als geändert
do $$
declare mid uuid; vid uuid;
begin
  select v.match_id, v.id into mid, vid from public.visits v limit 1;
  if mid is null then raise exception 'FAIL: keine Aufnahme für den Test vorhanden'; end if;
  alter table public.matches disable trigger matches_touch;
  update public.matches set updated_at = '2000-01-01' where id = mid;
  alter table public.matches enable trigger matches_touch;
  update public.visits set score = score where id = vid;
  if (select updated_at < '2001-01-01' from public.matches where id = mid) then raise exception 'FAIL: Änderung einer Aufnahme setzt updated_at nicht'; end if;
  raise notice 'ok  Änderung einer Aufnahme markiert das Spiel';
  alter table public.matches disable trigger matches_touch;
  update public.matches set updated_at = '2000-01-01' where id = mid;
  alter table public.matches enable trigger matches_touch;
  delete from public.visits where id = vid;
  if (select updated_at < '2001-01-01' from public.matches where id = mid) then raise exception 'FAIL: Löschen einer Aufnahme setzt updated_at nicht'; end if;
  raise notice 'ok  Rücknahme einer Aufnahme markiert das Spiel';
  update public.matches set updated_at = '2000-01-01' where id = mid;
  if (select updated_at < '2001-01-01' from public.matches where id = mid) then raise exception 'FAIL: updated_at wird nicht automatisch gesetzt'; end if;
  raise notice 'ok  updated_at wird bei jeder Änderung gesetzt';
end $$;
