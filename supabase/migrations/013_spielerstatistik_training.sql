-- 013 – Spielerstatistik über alle Turniere und Gegner fürs Training
-- Nur lesende Funktionen, keine Änderung an Tabellen oder Daten.
-- Gewertet werden Aufnahmen aus beendeten Spielen von Einzel-Startplätzen
-- (bei Teams ist nicht gespeichert, wer geworfen hat).

-- intern: Aufnahmen je Spieler mit Rest vor der Aufnahme
create or replace function public._player_visits(p_player uuid default null, p_public_only boolean default false)
returns table (player_id uuid, tournament_id uuid, match_id uuid, out_mode text, set_no int, leg_no int, visit_no int, score int, darts int, bust boolean, checkout boolean, rest_before int)
language sql stable security definer set search_path = public as $$
  select ep.player_id, v.tournament_id, v.match_id, t.out_mode, v.set_no, v.leg_no, v.visit_no, v.score, v.darts, v.bust, v.checkout,
         (t.start_score - coalesce(sum(case when v.bust then 0 else v.score end)
            over (partition by v.match_id, v.side, v.set_no, v.leg_no order by v.seq_no rows between unbounded preceding and 1 preceding), 0))::int
    from public.entry_players ep
    join public.entries e on e.id = ep.entry_id and e.kind = 'single'
    join public.tournaments t on t.id = e.tournament_id
    join public.visits v on v.entry_id = e.id
    join public.matches m on m.id = v.match_id and m.status = 'done'
   where (p_player is null or ep.player_id = p_player) and (not p_public_only or t.is_public)
$$;

-- intern: Kennzahlen je Spieler
create or replace function public._player_totals(p_public_only boolean default false)
returns table (player_id uuid, tournaments int, matches int, darts int, points int, f9_darts int, f9_points int, n180 int, n100 int, highest int, highest_finish int, legs_won int,
  scoring_visits int, scoring_darts int, scoring_points int, finish_visits int, finishes int)
language sql stable security definer set search_path = public as $$
  select player_id, count(distinct tournament_id)::int, count(distinct match_id)::int, sum(darts)::int, sum(pts)::int,
         coalesce(sum(darts) filter (where visit_no <= 3), 0)::int, coalesce(sum(pts) filter (where visit_no <= 3), 0)::int,
         (count(*) filter (where pts = 180))::int, (count(*) filter (where pts >= 100))::int, max(pts)::int,
         coalesce(max(pts) filter (where checkout), 0)::int, (count(*) filter (where checkout))::int,
         (count(*) filter (where rest_before > 170))::int, coalesce(sum(darts) filter (where rest_before > 170), 0)::int, coalesce(sum(pts) filter (where rest_before > 170), 0)::int,
         (count(*) filter (where rest_before <= 50 and out_mode = 'double'))::int, (count(*) filter (where rest_before <= 50 and out_mode = 'double' and checkout))::int
    from (select x.*, case when x.bust then 0 else x.score end as pts from public._player_visits(null, p_public_only) x) q
   group by player_id
$$;

-- Übersicht für die Spielerdatenbank (nur Gesamt-Admins)
create or replace function public.admin_player_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Nur Admins dürfen Spielerstatistiken sehen.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('wins',
      (select count(*) from public.matches m join public.entries e on e.id = m.winner and e.kind = 'single'
         join public.entry_players ep on ep.entry_id = e.id
        where m.status = 'done' and ep.player_id = s.player_id
          and exists (select 1 from public.visits v where v.match_id = m.id and v.entry_id = e.id)))), '[]'::jsonb)
    from public._player_totals(false) s);
end $$;

-- Einzelner Spieler: Spiele und eigene Aufnahmen (nur Gesamt-Admins)
create or replace function public.admin_player_profile(p_player uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Nur Admins dürfen Spielerstatistiken sehen.'; end if;
  return jsonb_build_object(
    'tournaments', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'date', t.event_date, 'start_score', t.start_score, 'out_mode', t.out_mode,
          'entry', e.name, 'team', e.kind = 'team') order by t.event_date desc nulls last, t.created_at desc), '[]'::jsonb)
        from public.entry_players ep join public.entries e on e.id = ep.entry_id join public.tournaments t on t.id = e.tournament_id where ep.player_id = p_player),
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'tournament_id', m.tournament_id, 'round', r.name, 'team', e.kind = 'team',
          'opponent', o.name, 'won', m.winner = e.id, 'sets', coalesce(m.sets_to_win, r.sets_to_win) > 0, 'source', m.result_source,
          'for', case when coalesce(m.sets_to_win, r.sets_to_win) > 0 then case when m.entry_a = e.id then m.sets_a else m.sets_b end else case when m.entry_a = e.id then m.legs_a else m.legs_b end end,
          'against', case when coalesce(m.sets_to_win, r.sets_to_win) > 0 then case when m.entry_a = e.id then m.sets_b else m.sets_a end else case when m.entry_a = e.id then m.legs_b else m.legs_a end end,
          'at', m.finished_at) order by m.finished_at desc nulls last), '[]'::jsonb)
        from public.entry_players ep join public.entries e on e.id = ep.entry_id
        join public.matches m on m.status = 'done' and (m.entry_a = e.id or m.entry_b = e.id)
        join public.rounds r on r.id = m.round_id
        left join public.entries o on o.id = case when m.entry_a = e.id then m.entry_b else m.entry_a end
       where ep.player_id = p_player),
    'visits', (select coalesce(jsonb_agg(to_jsonb(v) - 'player_id' order by v.match_id, v.set_no, v.leg_no, v.visit_no), '[]'::jsonb) from public._player_visits(p_player, false) v));
end $$;

-- Gegner fürs Training (ohne Anmeldung): nur Spielername und Wurfwerte aus öffentlichen Turnieren.
-- Spieler ohne Spielernamen erscheinen nicht, der bürgerliche Name wird nie ausgegeben.
create or replace function public.training_opponents() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', trim(p.nickname), 'darts', s.darts, 'points', s.points,
      'scoring_visits', s.scoring_visits, 'scoring_darts', s.scoring_darts, 'scoring_points', s.scoring_points,
      'finish_visits', s.finish_visits, 'finishes', s.finishes) order by lower(p.nickname)), '[]'::jsonb)
    from public._player_totals(true) s join public.players p on p.id = s.player_id
   where p.tournament_id is null and not p.archived and not p.is_test
     and nullif(trim(p.nickname), '') is not null and lower(trim(p.nickname)) <> lower(trim(p.name)) and s.scoring_visits >= 10
$$;

-- Supabase gibt neue Funktionen von selbst für anon/authenticated frei → ausdrücklich entziehen
revoke all on function public._player_visits(uuid, boolean), public._player_totals(boolean) from public, anon, authenticated;
revoke all on function public.admin_player_stats(), public.admin_player_profile(uuid) from public, anon;
grant execute on function public.admin_player_stats(), public.admin_player_profile(uuid) to authenticated;
grant execute on function public.training_opponents() to anon, authenticated;
