-- 007: Spieler löschen (abgesichert) und Testspieler kennzeichnen
--  * players.is_test: Testspieler, werden überall mit „Test“ markiert und lassen sich gesammelt löschen
--  * admin_delete_players(ids): löscht nur Spieler, die in keinem Turnier eingetragen sind;
--    eingetragene werden mit Turniernamen zurückgemeldet (sonst würden sie still aus Startplätzen verschwinden)
--  * direktes DELETE auf players ist nur noch über diese Funktion möglich (Policy entfernt)

alter table public.players add column if not exists is_test boolean not null default false;

drop policy if exists players_del on public.players;

create or replace function public.admin_delete_players(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r record; v_deleted int := 0; v_blocked jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then raise exception 'Nur Admins dürfen Spieler löschen.'; end if;
  for r in
    select p.id, p.name,
           (select string_agg(distinct t.name, ', ' order by t.name)
              from public.entry_players ep join public.entries e on e.id = ep.entry_id
              join public.tournaments t on t.id = e.tournament_id
             where ep.player_id = p.id) as used_in
      from public.players p where p.id = any(p_ids)
  loop
    if r.used_in is not null then
      v_blocked := v_blocked || jsonb_build_object('name', r.name, 'tournaments', r.used_in);
    else
      delete from public.players where id = r.id;
      v_deleted := v_deleted + 1;
    end if;
  end loop;
  return jsonb_build_object('deleted', v_deleted, 'blocked', v_blocked);
end $$;

revoke execute on function public.admin_delete_players(uuid[]) from public, anon;
grant execute on function public.admin_delete_players(uuid[]) to authenticated;
