-- =====================================================================
-- 006 – Beendetes Spiel wieder öffnen (z. B. falsch gemeldetes Ergebnis)
-- Erlaubt, solange die Folgespiele von Sieger und Verlierer noch nicht
-- begonnen haben. Automatisch aufgelöste Freilos-Spiele dazwischen werden
-- mit zurückgesetzt. Die Aufnahmen bleiben erhalten.
-- =====================================================================

-- Platz in einem Folgespiel wieder leeren (rekursiv durch Freilos-Ketten)
create or replace function public._unplace(p_tournament uuid, p_key text, p_slot text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  if p_key is null then return; end if;
  select * into m from public.matches where tournament_id = p_tournament and key = p_key for update;
  if m.id is null then return; end if;
  if m.status in ('live', 'done') then
    raise exception 'Das Folgespiel % hat schon begonnen – erst dieses Spiel korrigieren.', m.key;
  end if;
  if m.status = 'bye' then
    -- automatisch durchgereicht → Weitergabe ebenfalls zurücknehmen
    perform public._unplace(p_tournament, m.winner_to_key, m.winner_to_slot);
    perform public._unplace(p_tournament, m.loser_to_key, m.loser_to_slot);
  end if;
  if p_slot = 'a' then
    update public.matches set entry_a = null, bye_a = false where id = m.id;
  else
    update public.matches set entry_b = null, bye_b = false where id = m.id;
  end if;
  update public.matches set status = 'pending', winner = null, loser = null, result_source = null, board_id = null,
         queued_at = null, finished_at = null, updated_at = now() where id = m.id;
end $$;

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
    update public.matches set status = 'pending', entry_a = null, entry_b = null, board_id = null, updated_at = now() where id = g2.id;
  else
    perform public._unplace(m.tournament_id, m.winner_to_key, m.winner_to_slot);
    perform public._unplace(m.tournament_id, m.loser_to_key, m.loser_to_slot);
  end if;
  update public.matches set status = 'ready', winner = null, loser = null, result_source = null, board_id = null,
         queued_at = null, finished_at = null, updated_at = now() where id = p_match;
  update public.tournaments set status = 'running' where id = m.tournament_id and status = 'finished';
end $$;

revoke all on function public._unplace(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_reopen_match(uuid) from public, anon;
grant execute on function public.admin_reopen_match(uuid) to authenticated;
