-- 012: Runden "erst nach Freigabe starten" (z. B. Halbfinale/Finale mit Walk-on)
--  * rounds.needs_release: Spiele dieser Runde werden nicht automatisch einer Scheibe zugewiesen
--  * matches.released: von der Turnierleitung freigegeben (optional direkt auf eine Wunsch-Scheibe)

alter table public.rounds add column if not exists needs_release boolean not null default false;
alter table public.matches add column if not exists released boolean not null default false;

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
       and (not r.needs_release or mt.released)
     order by r.sched, mt.position limit 1 for update of mt skip locked;
    exit when nm is null;
    update public.matches set status = 'queued', board_id = b.id, queued_at = now(), updated_at = now() where id = nm;
  end loop;
end $$;

-- Runde auf Freigabe stellen / Freigabe-Pflicht aufheben
create or replace function public.admin_set_round_release(p_round uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  select tournament_id into tid from public.rounds where id = p_round;
  if tid is null or not public.can_manage(tid) then raise exception 'Keine Berechtigung.'; end if;
  update public.rounds set needs_release = p_on where id = p_round;
  if p_on then
    -- schon aufgerufene, aber noch nicht begonnene Spiele dieser Runde wieder von der Scheibe nehmen
    update public.matches set status = 'ready', board_id = null, queued_at = null, updated_at = now()
     where round_id = p_round and status = 'queued' and not released;
  end if;
  perform public._assign_boards(tid);
end $$;

-- Spiel freigeben, optional direkt auf eine bestimmte Scheibe (z. B. Hauptscheibe/Bühne)
create or replace function public.admin_release_match(p_match uuid, p_board uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches; bo public.boards; busy public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null or not public.can_manage(m.tournament_id) then raise exception 'Keine Berechtigung.'; end if;
  if m.status not in ('ready', 'queued') then raise exception 'Nur wartende Spiele können freigegeben werden.'; end if;
  if m.entry_a is null or m.entry_b is null then raise exception 'Die Gegner stehen noch nicht fest.'; end if;
  if p_board is null then
    update public.matches set released = true, updated_at = now() where id = m.id;
  else
    select * into bo from public.boards where id = p_board and tournament_id = m.tournament_id;
    if bo.id is null then raise exception 'Scheibe gehört nicht zu diesem Turnier.'; end if;
    if not bo.active then raise exception 'Scheibe % ist deaktiviert.', bo.number; end if;
    select * into busy from public.matches where board_id = bo.id and status = 'live' and id <> m.id limit 1;
    if busy.id is not null then
      raise exception 'Auf Scheibe % läuft gerade ein Spiel – bitte danach freigeben oder eine andere Scheibe wählen.', bo.number;
    end if;
    -- ein dort nur aufgerufenes Spiel geht zurück in die Warteschlange (bekommt die nächste freie Scheibe)
    update public.matches set status = 'ready', board_id = null, queued_at = null, updated_at = now()
     where board_id = bo.id and status = 'queued' and id <> m.id;
    update public.matches set released = true, status = 'queued', board_id = bo.id, queued_at = now(), updated_at = now() where id = m.id;
  end if;
  perform public._assign_boards(m.tournament_id);
end $$;

-- Hand-Zuweisung zählt als Freigabe; "Von Scheibe nehmen" hebt sie wieder auf
create or replace function public.admin_set_board(p_match uuid, p_board uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null or not public.can_manage(m.tournament_id) then raise exception 'Keine Berechtigung.'; end if;
  if p_board is not null and not exists (select 1 from public.boards where id = p_board and tournament_id = m.tournament_id) then
    raise exception 'Scheibe gehört nicht zu diesem Turnier.';
  end if;
  if m.status not in ('ready', 'queued') then raise exception 'Nur wartende Spiele können verschoben werden.'; end if;
  update public.matches set board_id = p_board, status = case when p_board is null then 'ready' else 'queued' end,
         queued_at = case when p_board is null then null else now() end, released = (p_board is not null),
         updated_at = now() where id = p_match;
end $$;

-- Wieder geöffnetes Spiel braucht in Freigabe-Runden erneut eine Freigabe
create or replace function public.admin_reopen_match(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches; g2 public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null or not public.can_manage(m.tournament_id) then raise exception 'Keine Berechtigung.'; end if;
  if m.status <> 'done' then raise exception 'Nur beendete Spiele können wieder geöffnet werden.'; end if;
  if m.reset_key is not null then
    select * into g2 from public.matches where tournament_id = m.tournament_id and key = m.reset_key for update;
    if g2.status in ('live', 'done') then raise exception 'Das Entscheidungsspiel hat schon begonnen – erst dieses korrigieren.'; end if;
    update public.matches set status = 'pending', entry_a = null, entry_b = null, board_id = null, released = false, updated_at = now() where id = g2.id;
  else
    perform public._unplace(m.tournament_id, m.winner_to_key, m.winner_to_slot);
    perform public._unplace(m.tournament_id, m.loser_to_key, m.loser_to_slot);
  end if;
  update public.matches set status = 'ready', winner = null, loser = null, result_source = null, board_id = null,
         queued_at = null, finished_at = null, released = false, updated_at = now() where id = p_match;
  update public.tournaments set status = 'running' where id = m.tournament_id and status = 'finished';
end $$;

revoke execute on function public.admin_set_round_release(uuid, boolean) from public, anon;
grant execute on function public.admin_set_round_release(uuid, boolean) to authenticated;
revoke execute on function public.admin_release_match(uuid, uuid) from public, anon;
grant execute on function public.admin_release_match(uuid, uuid) to authenticated;

-- Fällt ein Spiel zurück auf "offen" (z. B. nach Korrektur eines Vorspiels), gilt die Freigabe nicht mehr
create or replace function public._release_reset() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'pending' then new.released := false; end if;
  return new;
end $$;
drop trigger if exists matches_release_reset on public.matches;
create trigger matches_release_reset before update on public.matches
  for each row execute function public._release_reset();
revoke execute on function public._release_reset() from public, anon, authenticated;
