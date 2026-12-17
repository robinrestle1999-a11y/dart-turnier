-- 009: Scheibe deaktivieren/löschen gibt aufgerufene Spiele frei
--  * Scheibe deaktiviert: aufgerufenes (noch nicht begonnenes) Spiel → zurück in die Warteschlange,
--    danach freie Scheiben neu belegen. Ein laufendes Spiel bleibt bis zum Ende auf der Scheibe.
--  * Scheibe aktiviert: bekommt sofort das nächste wartende Spiel.
--  * Scheibe gelöscht: aufgerufenes Spiel zurück in die Warteschlange; mit laufendem Spiel nicht löschbar.

create or replace function public._board_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare tst text;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.matches where board_id = old.id and status = 'live') then
      raise exception 'Auf Scheibe % läuft gerade ein Spiel – erst nach dem Spiel löschen.', old.number;
    end if;
    update public.matches set status = 'ready', board_id = null, queued_at = null, updated_at = now()
     where board_id = old.id and status = 'queued';
    return old;
  end if;
  if new.active is distinct from old.active then
    if not new.active then
      update public.matches set status = 'ready', board_id = null, queued_at = null, updated_at = now()
       where board_id = new.id and status = 'queued';
    end if;
    select status into tst from public.tournaments where id = new.tournament_id;
    if tst = 'running' then perform public._assign_boards(new.tournament_id); end if;
  end if;
  return new;
end $$;

drop trigger if exists board_changed_upd on public.boards;
create trigger board_changed_upd after update of active on public.boards
  for each row execute function public._board_changed();
drop trigger if exists board_changed_del on public.boards;
create trigger board_changed_del before delete on public.boards
  for each row execute function public._board_changed();

revoke execute on function public._board_changed() from public, anon, authenticated;
