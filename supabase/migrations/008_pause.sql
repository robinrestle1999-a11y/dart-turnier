-- 008: Startplätze pausieren (z. B. Arzttermin zwischen 15 und 16 Uhr)
--  * entries.paused_until: bis wann der Startplatz nicht aufgerufen wird ('infinity' = bis auf Weiteres)
--  * _assign_boards überspringt Spiele mit pausiertem Startplatz → Scheiben bleiben nicht blockiert,
--    das nächste Spiel rückt vor. Nach Ablauf der Zeit wird das Spiel wieder normal (vorne) eingereiht.
--  * admin_pause_entry: pausieren / zurückmelden; ein bereits aufgerufenes (noch nicht begonnenes) Spiel
--    wird dabei von der Scheibe genommen und die Scheibe neu belegt.

alter table public.entries add column if not exists paused_until timestamptz;

create or replace function public._is_paused(p_entry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select paused_until > now() from public.entries where id = p_entry), false)
$$;

create or replace function public._assign_boards(p_tournament uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b record; nm uuid;
begin
  for b in
    select bo.id from public.boards bo
     where bo.tournament_id = p_tournament and bo.active
       and not exists (select 1 from public.matches x where x.board_id = bo.id and x.status in ('queued', 'live'))
     order by bo.number
  loop
    select mt.id into nm from public.matches mt join public.rounds r on r.id = mt.round_id
     where mt.tournament_id = p_tournament and mt.status = 'ready' and mt.board_id is null
       and not public._is_paused(mt.entry_a) and not public._is_paused(mt.entry_b)
     order by r.sched, mt.position limit 1 for update of mt skip locked;
    exit when nm is null;
    update public.matches set status = 'queued', board_id = b.id, queued_at = now(), updated_at = now() where id = nm;
  end loop;
end $$;

create or replace function public.admin_pause_entry(p_entry uuid, p_until timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare e public.entries; tst text;
begin
  select * into e from public.entries where id = p_entry;
  if e.id is null or not public.can_manage(e.tournament_id) then raise exception 'Keine Berechtigung.'; end if;
  if p_until is not null and p_until <= now() then p_until := null; end if;
  update public.entries set paused_until = p_until where id = p_entry;
  if p_until is not null then
    -- aufgerufenes, aber noch nicht begonnenes Spiel freigeben
    update public.matches set status = 'ready', board_id = null, queued_at = null, updated_at = now()
     where tournament_id = e.tournament_id and status = 'queued' and (entry_a = p_entry or entry_b = p_entry);
  end if;
  select status into tst from public.tournaments where id = e.tournament_id;
  if tst = 'running' then perform public._assign_boards(e.tournament_id); end if;
  -- Änderung für Echtzeit-Anzeigen sichtbar machen (Bildschirme hören auf matches)
  update public.matches set updated_at = now()
   where tournament_id = e.tournament_id and status = 'ready' and (entry_a = p_entry or entry_b = p_entry);
end $$;

revoke execute on function public._is_paused(uuid) from public, anon, authenticated;
revoke execute on function public.admin_pause_entry(uuid, timestamptz) from public, anon;
grant execute on function public.admin_pause_entry(uuid, timestamptz) to authenticated;
