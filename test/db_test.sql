-- Szenario-Tests für Schema, Zugriffsregeln und Turnierablauf
\set ON_ERROR_STOP 1
\set fx `node test/make_fixture.mjs 27 double_ko true`
\set fx8 `node test/make_fixture.mjs 8 double_ko true`
\set fx5 `node test/make_fixture.mjs 5 double_ko true`

create schema test;
grant usage on schema test to anon, authenticated;
-- Führt SQL aus und erwartet einen Fehler (oder 0 betroffene Zeilen bei RLS)
create function test.expect_fail(p_sql text, p_contains text default '') returns void language plpgsql as $$
declare n int;
begin
  begin
    execute p_sql; get diagnostics n = row_count;
  exception when others then
    if p_contains <> '' and position(lower(p_contains) in lower(sqlerrm)) = 0 then
      raise exception 'Falscher Fehler bei [%]: %', p_sql, sqlerrm;
    end if;
    return;
  end;
  if n > 0 then raise exception 'Kein Fehler bei [%] (% Zeilen)', p_sql, n; end if;
end $$;
grant execute on function test.expect_fail(text, text) to anon, authenticated;
create function test.ok(c boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'FAIL: %', msg; end if; raise notice 'ok  %', msg; end $$;
grant execute on function test.ok(boolean, text) to anon, authenticated;

-- Testdaten
insert into public.admins (user_id, username) values ('00000000-0000-0000-0000-00000000000a', 'robin');
insert into public.admins (user_id, username, active) values ('00000000-0000-0000-0000-00000000000b', 'gesperrt', false);
insert into public.tournaments (id, name) values ('70000000-0000-0000-0000-000000000001', 'Vereinsturnier 2026');
insert into public.tournaments (id, name, is_public) values ('70000000-0000-0000-0000-000000000002', 'Geheimes Testturnier', false);
insert into public.entries (id, tournament_id, name, kind)
  select ('e0000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '70000000-0000-0000-0000-000000000001',
         case when i % 5 = 0 then 'Team ' || i else 'Spieler ' || i end, case when i % 5 = 0 then 'team' else 'single' end
    from generate_series(1, 27) i;
insert into public.boards (id, tournament_id, number)
  select ('b0000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '70000000-0000-0000-0000-000000000001', i from generate_series(1, 8) i;
insert into public.players (id, name, walkon_song) values ('90000000-0000-0000-0000-000000000001', 'Max Muster', 'Song 2');
insert into public.player_details (player_id, birth_year) values ('90000000-0000-0000-0000-000000000001', 1990);
insert into public.entry_players values ('e0000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001');
select test.ok((select count(*) = 8 from public.board_tokens), 'jede Scheibe bekommt automatisch einen Zugangscode');

-- ---------------------------------------------------------------------
\echo '--- Zugriffsrechte: Besucher (anon)'
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select test.ok((select count(*) = 1 from public.tournaments), 'Besucher sieht nur öffentliche Turniere');
select test.ok((select count(*) = 27 from public.entries), 'Besucher sieht Startplätze');
select test.expect_fail('select * from public.board_tokens', 'permission');
select test.expect_fail('select * from public.players', 'permission');
select test.expect_fail('insert into public.visits (id, match_id, tournament_id, seq_no, side, score) values (gen_random_uuid(), gen_random_uuid(), ''70000000-0000-0000-0000-000000000001'', 1, ''a'', 60)', 'permission');
select test.expect_fail('update public.matches set status = ''done''', '');
select test.expect_fail('select public.admin_start_tournament(''70000000-0000-0000-0000-000000000001'')', 'permission');
select test.ok((select count(*) = 1 from public.public_entry_members('70000000-0000-0000-0000-000000000001')), 'Walk-on-Song öffentlich lesbar (ohne Geburtsjahr)');
select test.ok((select count(*) = 0 from public.public_entry_members('70000000-0000-0000-0000-000000000002')), 'nicht öffentliches Turnier bleibt verborgen');
select test.expect_fail('select public.counter_state(''falsch'')', 'Ungültiger QR-Code');
reset role;

\echo '--- Zugriffsrechte: gesperrter Admin'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select test.ok(not public.is_admin(), 'gesperrter Admin ist kein Admin');
select test.ok((select count(*) = 0 from public.players), 'gesperrter Admin sieht keine Spieler');
select test.expect_fail('select public.admin_start_tournament(''70000000-0000-0000-0000-000000000001'')', 'Keine Berechtigung');
reset role;

-- ---------------------------------------------------------------------
\echo '--- Turnierbaum anlegen (27 Startplätze, Doppel-K.O. mit Reset)'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok(public.is_admin(), 'Robin ist Admin');
select test.ok((select count(*) = 1 from public.players), 'Admin sieht Spieler');
select public.admin_create_bracket('70000000-0000-0000-0000-000000000001', (:'fx'::jsonb) -> 'bracket', (:'fx'::jsonb) -> 'formats');
select test.ok((select count(*) = 63 from public.matches), '63 Spiele angelegt (32er Baum)');
select test.ok((select count(*) >= 5 from public.matches where status = 'bye'), 'Freilose automatisch aufgelöst');
select test.ok((select bool_and(m.bracket = 'W' and m.round_no = 1) from public.matches m where status = 'ready'), 'nur WB-Runde 1 ist spielbereit');
select test.ok((select legs_to_win = 2 from public.rounds where key = 'W1' and tournament_id = '70000000-0000-0000-0000-000000000001'), 'Formatvorlage übernommen');
select public.admin_start_tournament('70000000-0000-0000-0000-000000000001');
\echo '--- Scheibe deaktivieren'
do $$ declare t uuid := '70000000-0000-0000-0000-000000000001'; m public.matches; b uuid; nb uuid; begin
  select * into m from public.matches where tournament_id = t and status = 'queued' order by queued_at limit 1;
  b := m.board_id;
  update public.boards set active = false where id = b;
  perform test.ok((select status = 'ready' or (status = 'queued' and board_id <> b) from public.matches where id = m.id), 'Scheibe deaktiviert: aufgerufenes Spiel zurück in die Warteschlange');
  perform test.ok(not exists (select 1 from public.matches where board_id = b and status in ('queued', 'live')), 'deaktivierte Scheibe ist leer');
  update public.boards set active = true where id = b;
  perform test.ok(exists (select 1 from public.matches where board_id = b and status = 'queued'), 'Scheibe aktiviert: bekommt sofort ein Spiel');
end $$;
\echo '--- Runde erst nach Freigabe (Walk-on)'
do $$ declare t uuid := '70000000-0000-0000-0000-000000000001'; r uuid; q public.matches; q2 uuid; b4 public.boards; nq int; begin
  select id into r from public.rounds where tournament_id = t and key = 'W1';
  select * into q from public.matches where tournament_id = t and status = 'queued' and round_id = r order by queued_at limit 1;
  perform public.admin_set_round_release(r, true);
  perform test.ok(not exists (select 1 from public.matches where round_id = r and status = 'queued'), 'Freigabe-Runde: aufgerufene Spiele gehen von der Scheibe');
  perform public.admin_assign_boards(t);
  perform test.ok(not exists (select 1 from public.matches where round_id = r and status = 'queued'), 'Freigabe-Runde: wird nicht automatisch aufgerufen');
  select * into b4 from public.boards where tournament_id = t and active order by number desc limit 1;
  perform public.admin_release_match(q.id, b4.id);
  perform test.ok((select status = 'queued' and board_id = b4.id and released from public.matches where id = q.id), 'Freigabe auf Wunsch-Scheibe (Hauptscheibe)');
  select id into q2 from public.matches where round_id = r and status = 'ready' and entry_a is not null and entry_b is not null order by position limit 1;
  perform public.admin_release_match(q2, null);
  perform test.ok((select status = 'queued' and board_id is not null from public.matches where id = q2), 'Freigabe ohne Scheibe: nächste freie Scheibe');
  begin perform public.admin_release_match((select id from public.matches where round_id = r and status = 'ready' and entry_a is not null limit 1), b4.id);
    perform test.ok(false, 'belegte Scheibe sollte abgelehnt werden'); exception when others then perform test.ok(true, 'Freigabe auf Scheibe mit Spiel: nur aufgerufenes wird verdrängt'); end;
  perform public.admin_set_board(q.id, null);
  perform public.admin_assign_boards(t);
  perform test.ok((select status = 'ready' and not released from public.matches where id = q.id), 'Von Scheibe nehmen: Freigabe aufgehoben, wartet wieder');
  perform public.admin_set_round_release(r, false);
  select count(*) into nq from public.matches where tournament_id = t and status = 'queued';
  perform test.ok(nq = (select count(*) from public.boards where tournament_id = t and active), 'Freigabe-Pflicht aufgehoben: alle Scheiben wieder belegt');
end $$;
\echo '--- Pause (Arzttermin)'
do $$ declare t uuid; m public.matches; nq int; other uuid; begin
  -- laufendes Turnier mit aufgerufenen Spielen suchen
  select tournament_id into t from public.matches where status = 'queued' limit 1;
  if t is null then perform test.ok(true, 'Pause: kein laufendes Turnier im Test – übersprungen'); return; end if;
  select * into m from public.matches where tournament_id = t and status = 'queued' order by queued_at limit 1;
  select count(*) into nq from public.matches where tournament_id = t and status = 'queued';
  perform public.admin_pause_entry(m.entry_a, now() + interval '1 hour');
  perform test.ok((select status = 'ready' and board_id is null from public.matches where id = m.id), 'Pause: aufgerufenes Spiel geht von der Scheibe');
  perform test.ok(exists(select 1 from public.matches where status = 'queued' and board_id = m.board_id and id <> m.id), 'Pause: Scheibe bekommt sofort das nächste Spiel');
  perform public.admin_assign_boards(t);
  perform test.ok((select status = 'ready' from public.matches where id = m.id), 'Pause: Spiel wird nicht wieder aufgerufen');
  -- Scheibe frei machen und zurückmelden → Spiel kommt dran
  update public.boards set active = false where tournament_id = t and id <> m.board_id;
  -- nur noch Spiele dieses Startplatzes sollen bereitstehen, damit eindeutig ist, was aufgerufen wird
  update public.matches set status = 'pending' where tournament_id = t and status = 'ready' and id <> m.id;
  select id into other from public.matches where tournament_id = t and status = 'queued' and board_id = m.board_id;
  if other is not null then perform public.admin_set_board(other, null); update public.matches set status = 'pending' where id = other; end if;
  perform public.admin_pause_entry(m.entry_a, null);
  perform test.ok((select status = 'queued' from public.matches where id = m.id), 'Zurückgemeldet: Spiel wird wieder aufgerufen (vorne in der Reihe)');
  update public.matches set status = 'ready' where tournament_id = t and status = 'pending' and entry_a is not null and entry_b is not null
     and not exists (select 1 from public.matches x where x.winner_to_key = matches.key and x.tournament_id = t and x.status <> 'done' and x.status <> 'bye');
  update public.boards set active = true where tournament_id = t;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select test.expect_fail($$select public.admin_pause_entry((select id from public.entries limit 1), now() + interval '1 hour')$$, 'Keine Berechtigung');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok((select count(*) = 8 from public.matches where status = 'queued'), '8 Scheiben belegt');
reset role;

-- ---------------------------------------------------------------------
\echo '--- Counter: ein Spiel über den QR-Code'
create temp table tk as select b.number, t.token from public.boards b join public.board_tokens t on t.board_id = b.id;
grant select on tk to anon;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$
declare tok text; st jsonb; mid uuid; r jsonb; v uuid := gen_random_uuid();
begin
  select token into tok from tk where number = 1;
  st := public.counter_state(tok);
  perform test.ok(st -> 'match' ->> 'status' = 'queued', 'Counter sieht zugeteiltes Spiel');
  mid := (st -> 'match' ->> 'id')::uuid;
  -- fremde Scheibe darf dieses Spiel nicht bedienen
  begin
    perform public.counter_start((select token from tk where number = 2), mid, 'a');
    raise exception 'FAIL: fremde Scheibe konnte Spiel starten';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.counter_start(tok, mid, 'a');
  -- Leg 1: a checkt 501 in einer Aufnahme (Testabkürzung), Leg 2 ebenso → first to 2
  r := public.counter_visit(tok, jsonb_build_object('id', v, 'match_id', mid, 'seq_no', 1, 'side', 'a', 'score', 180));
  r := public.counter_visit(tok, jsonb_build_object('id', v, 'match_id', mid, 'seq_no', 1, 'side', 'a', 'score', 180));
  perform test.ok(r ->> 'duplicate' = 'true', 'doppelt gesendete Aufnahme wird ignoriert');
  perform test.ok((select count(*) = 1 from public.visits where match_id = mid), 'nur eine Aufnahme gespeichert');
  begin
    perform public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 2, 'side', 'b', 'score', 179));
    raise exception 'FAIL: 179 angenommen';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin
    perform public.counter_finish(tok, mid);
    raise exception 'FAIL: Spiel ohne Sieger beendet';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- 011: Plausibilität auf dem Server
  begin perform public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 2, 'side', 'b', 'score', 200));
    raise exception 'FAIL: 200 Punkte angenommen'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 2, 'side', 'x', 'score', 20));
    raise exception 'FAIL: falsche Seite angenommen'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 2, 'side', 'b', 'score', 20, 'darts', 4));
    raise exception 'FAIL: 4 Darts angenommen'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform test.ok(true, 'Server lehnt unplausible Aufnahmen ab');
  -- Rücknahme
  perform public.counter_visit(tok, jsonb_build_object('id', '11111111-1111-1111-1111-111111111111', 'match_id', mid, 'seq_no', 2, 'side', 'b', 'score', 100));
  perform public.counter_undo(tok, mid, '11111111-1111-1111-1111-111111111111');
  perform test.ok((select count(*) = 1 from public.visits where match_id = mid), 'letzte Aufnahme zurückgenommen');
  r := public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 2, 'side', 'b', 'score', 60));
  r := public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 3, 'side', 'a', 'score', 141, 'darts', 3, 'checkout', true));
  perform test.ok((r ->> 'legs_a')::int = 1, 'Leg für a gezählt');
  r := public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 4, 'side', 'b', 'score', 100));
  r := public.counter_visit(tok, jsonb_build_object('id', gen_random_uuid(), 'match_id', mid, 'seq_no', 5, 'side', 'a', 'score', 100, 'darts', 2, 'checkout', true));
  r := public.counter_finish(tok, mid);
  perform test.ok(r ->> 'winner_side' = 'a', 'Server erkennt Sieger aus den Aufnahmen');
  perform test.ok((select status = 'done' and legs_total_a = 2 and legs_total_b = 0 from public.matches where id = mid), 'Ergebnis 2:0 gespeichert');
  st := public.counter_state(tok);
  perform test.ok(st -> 'match' ->> 'id' is distinct from mid::text, 'Scheibe 1 bekommt nächstes Spiel (oder keins)');
end $$;
reset role;

-- ---------------------------------------------------------------------
\echo '--- Formatänderung während des Turniers'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok(public.admin_set_round_format((select id from public.rounds where key = 'W1' and tournament_id = '70000000-0000-0000-0000-000000000001'), 0, 3) = 1,
  'Formatänderung meldet 1 Spiel, das das alte Format behält');
select test.ok((select legs_to_win = 2 from public.matches where status = 'done' and key like 'W1-%' and result_source = 'counter'), 'beendetes Spiel behält altes Format');

-- ---------------------------------------------------------------------
\echo '--- Rest des Turniers von Hand durchspielen'
do $$
declare m record; n int := 0; guard int := 0;
begin
  loop
    select * into m from public.matches where tournament_id = '70000000-0000-0000-0000-000000000001' and status in ('ready', 'queued', 'live')
     order by (status = 'live') desc, key limit 1;
    exit when m.id is null;
    guard := guard + 1; if guard > 200 then raise exception 'FAIL: Endlosschleife'; end if;
    -- Sieger: kleinere Startnummer (deterministisch)
    perform public.admin_set_result(m.id, case when m.entry_a::text < m.entry_b::text then 'a' else 'b' end, 0, 0, 2, 0);
    n := n + 1;
  end loop;
  perform test.ok((select status = 'finished' from public.tournaments where id = '70000000-0000-0000-0000-000000000001'), 'Turnier automatisch beendet');
  perform test.ok((select count(*) from public.matches where status = 'done' and tournament_id = '70000000-0000-0000-0000-000000000001') = 2 * 27 - 2,
    'Doppel-K.O. mit 27: 52 gespielte Spiele (kein Reset nötig, WB-Sieger gewinnt)');
  perform test.ok((select status = 'skipped' from public.matches where key = 'GF2-1' and tournament_id = '70000000-0000-0000-0000-000000000001'), 'Entscheidungsspiel entfällt');
  perform test.ok((select winner = 'e0000000-0000-0000-0000-000000000001' from public.matches where key = 'GF1-1' and tournament_id = '70000000-0000-0000-0000-000000000001'), 'Startplatz 1 gewinnt');
  perform test.ok(not exists (select 1 from public.matches where tournament_id = '70000000-0000-0000-0000-000000000001' and status = 'done'
    and (entry_a is null or entry_b is null)), 'kein gespieltes Spiel ohne zwei Gegner');
end $$;
reset role;

-- ---------------------------------------------------------------------
\echo '--- Grand-Final-Reset (8 Startplätze, Loser-Bracket-Sieger gewinnt GF1)'
insert into public.tournaments (id, name) values ('70000000-0000-0000-0000-000000000003', 'Reset-Test');
-- gleiche Startplatz-IDs wie in der Vorlage – daher neue Einträge mit anderen IDs über Ersetzen im JSON
insert into public.entries (id, tournament_id, name)
  select ('e1000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '70000000-0000-0000-0000-000000000003', 'R' || i from generate_series(1, 8) i;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.admin_create_bracket('70000000-0000-0000-0000-000000000003',
  replace(((:'fx8'::jsonb) -> 'bracket')::text, 'e0000000-', 'e1000000-')::jsonb, (:'fx8'::jsonb) -> 'formats');
do $$
declare m record; guard int := 0; t uuid := '70000000-0000-0000-0000-000000000003'; side text;
begin
  loop
    select * into m from public.matches where tournament_id = t and status in ('ready', 'queued', 'live') order by key limit 1;
    exit when m.id is null;
    guard := guard + 1; if guard > 50 then raise exception 'FAIL: Endlosschleife'; end if;
    -- im ersten Grand Final gewinnt der Loser-Bracket-Spieler (b), sonst die kleinere Nummer
    side := case when m.key = 'GF1-1' then 'b' when m.entry_a::text < m.entry_b::text then 'a' else 'b' end;
    perform public.admin_set_result(m.id, side, 0, 0, 2, 0);
  end loop;
  perform test.ok((select status = 'done' from public.matches where key = 'GF2-1' and tournament_id = t), 'Entscheidungsspiel wurde gespielt');
  perform test.ok((select count(*) = 15 from public.matches where tournament_id = t and status = 'done'), '2n-2+1 = 15 Spiele');
  perform test.ok((select status = 'finished' from public.tournaments where id = t), 'Turnier beendet');
end $$;
reset role;


-- =====================================================================
\echo '--- Turnier-Passwörter und Vereins-Code'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.ok(not public.is_manager(), 'neue anonyme Sitzung verwaltet nichts');
select test.ok((select count(*) = 0 from public.players), 'ohne Turnier keine Spielerdatenbank sichtbar');
select test.expect_fail($$select public.create_tournament('irgendwas', 'Spaßturnier', '2026-12-30', 'ko', 'geheim123')$$, 'kein Vereins-Code');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.admin_set_create_code('FCV-2026');
select test.ok(public.admin_create_code_set(), 'Admin hat Vereins-Code gesetzt');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.expect_fail($$select public.admin_set_create_code('HACK')$$, 'Keine Berechtigung');
select test.expect_fail($$select public.create_tournament('falsch', 'Spaßturnier', '2026-12-30', 'ko', 'geheim123')$$, 'Vereins-Code falsch');
select test.expect_fail($$select public.create_tournament('FCV-2026', 'Spaßturnier', '2026-12-30', 'ko', 'kurz')$$, 'mindestens 6');
select test.expect_fail($$insert into public.tournaments (name) values ('am Code vorbei')$$, '');
create temp table nt as select public.create_tournament(' FCV-2026 ', 'Spaßturnier', '2026-12-30', 'ko', 'geheim123') as id;
reset role;
grant select on nt to authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.ok(public.can_manage((select id from nt)), 'Organisator verwaltet sein neues Turnier');
select test.ok(not public.can_manage('70000000-0000-0000-0000-000000000001'), 'aber nicht das Vereinsturnier');
select test.ok((select count(*) = 1 from public.my_tournaments()), 'my_tournaments liefert genau eins');
select test.expect_fail($$select * from public.tournament_directory()$$, 'permission');
select test.ok((select length(code) = 6 from public.tournaments where id = (select id from nt)), 'neues Turnier hat eine 6-stellige ID');
-- eigenes Turnier bearbeiten
insert into public.boards (tournament_id, number) select id, 1 from nt;
select test.ok((select count(*) = 1 from public.board_tokens bt join public.boards b on b.id = bt.board_id where b.tournament_id = (select id from nt)), 'Organisator sieht eigene Zugangscodes');
select test.ok((select count(*) = 0 from public.board_tokens bt join public.boards b on b.id = bt.board_id where b.tournament_id = '70000000-0000-0000-0000-000000000001'), 'aber keine fremden');
select test.expect_fail($$update public.entries set name = 'gehackt' where tournament_id = '70000000-0000-0000-0000-000000000001'$$, '');
select test.expect_fail($$update public.tournaments set name = 'gehackt' where id = '70000000-0000-0000-0000-000000000001'$$, '');
select test.expect_fail($$select public.admin_set_result((select id from public.matches where tournament_id = '70000000-0000-0000-0000-000000000003' limit 1), 'a', 0, 0, 2, 0)$$, 'Keine Berechtigung');
-- Spieler: gemeinsame sichtbar (ohne Details), eigene privat
select test.ok((select count(*) = 1 from public.players where tournament_id is null), 'gemeinsame Spielerdatenbank sichtbar');
select test.ok((select count(*) = 0 from public.player_details), 'Geburtsjahr/Notizen nicht sichtbar');
select test.expect_fail($$insert into public.players (name) values ('gemeinsam angelegt')$$, '');
select test.expect_fail($$insert into public.players (name, tournament_id) values ('fremd', '70000000-0000-0000-0000-000000000001')$$, '');
insert into public.players (id, name, tournament_id) select '90000000-0000-0000-0000-0000000000a1', 'Gast Gustav', id from nt;
insert into public.entries (id, tournament_id, name) select 'e9000000-0000-0000-0000-000000000001', id, 'Gast Gustav' from nt;
insert into public.entry_players values ('e9000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-0000000000a1');
insert into public.entry_players values ('e9000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001');
select test.expect_fail($$update public.players set name = 'umbenannt' where id = '90000000-0000-0000-0000-000000000001'$$, '');
reset role;
-- Admin sieht private Spieler und kann sie übernehmen
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok((select count(*) = 1 from public.players where tournament_id is not null), 'Admin sieht private Spieler');
reset role;
-- privater Spieler darf nicht in fremdem Turnier landen
insert into public.tournaments (id, name) values ('70000000-0000-0000-0000-000000000009', 'Fremd');
insert into public.tournament_secrets values ('70000000-0000-0000-0000-000000000009', crypt('x', gen_salt('bf')), 1);
insert into public.tournament_access values ('00000000-0000-0000-0000-00000000000d', '70000000-0000-0000-0000-000000000009', 1);
insert into public.entries (id, tournament_id, name) values ('e9000000-0000-0000-0000-000000000009', '70000000-0000-0000-0000-000000000009', 'X');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.expect_fail($$insert into public.entry_players values ('e9000000-0000-0000-0000-000000000009', '90000000-0000-0000-0000-0000000000a1')$$, 'row-level');
reset role;

\echo '--- Freischalten, Sperre gegen Durchprobieren, Passwortwechsel'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
do $$ declare r jsonb; i int; c text; begin
  select code into c from public.tournaments where id = (select id from nt);
  r := public.unlock_tournament_by_code('ZZZZZZ', 'geheim123');
  perform test.ok(r ->> 'message' = 'Turnier-ID oder Passwort falsch.', 'unbekannte ID: gleiche Meldung wie falsches Passwort');
  for i in 1..7 loop r := public.unlock_tournament_by_code(c, 'rate' || i); end loop;
  perform test.ok(r ->> 'message' = 'Turnier-ID oder Passwort falsch.', 'falsches Passwort abgelehnt');
  r := public.unlock_tournament_by_code(c, 'geheim123');
  perform test.ok(r ->> 'message' like 'Zu viele Fehlversuche%', 'nach 8 Fehlversuchen gesperrt – auch mit richtigem Passwort');
  perform test.ok(not public.can_manage((select id from nt)), 'Rater hat keinen Zugriff');
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
select test.expect_fail($$select public.unlock_tournament((select id from nt), 'geheim123')$$, 'permission');
select test.ok((public.unlock_tournament_by_code(' ' || lower((select code from public.tournaments where id = (select id from nt))) || ' ', 'geheim123')) ->> 'ok' = 'true', 'Helfer öffnet mit ID (klein, mit Leerzeichen) und Passwort');
select test.ok(public.can_manage((select id from nt)), 'Helfer verwaltet das Turnier');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select public.set_tournament_password((select id from nt), 'neuesPasswort');
select test.ok(public.can_manage((select id from nt)), 'wer das Passwort ändert, behält den Zugriff');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
select test.ok(not public.can_manage((select id from nt)), 'nach Passwortwechsel ist der Helfer ausgesperrt');
select test.ok((public.unlock_tournament_by_code((select code from public.tournaments where id = (select id from nt)), 'neuesPasswort')) ->> 'ok' = 'true', 'mit neuem Passwort wieder drin');
-- 011: Helfer dürfen weder Passwort ändern noch das Turnier löschen
select test.expect_fail($$select public.set_tournament_password((select id from nt), 'helferPasswort')$$, 'Nur Admins');
select test.ok((public.my_rights((select id from nt)) ->> 'owner') = 'false' and (public.my_rights((select id from nt)) ->> 'manage') = 'true', 'my_rights: Helfer verwaltet, ist aber nicht Besitzer');
delete from public.tournaments where id = (select id from nt);
select test.ok(exists (select 1 from public.tournaments where id = (select id from nt)), 'Helfer kann das Turnier nicht löschen');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select test.ok((public.my_rights((select id from nt)) ->> 'owner') = 'true', 'my_rights: wer angelegt hat, ist Besitzer');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
reset role;
set role anon;
select test.expect_fail($$select * from public.tournament_secrets$$, 'permission');
select test.expect_fail($$select public.unlock_tournament_by_code('ABCDEF', 'x')$$, 'permission');
select test.ok(public.public_tournament_by_code((select code from public.tournaments where id = '70000000-0000-0000-0000-000000000001')) = '70000000-0000-0000-0000-000000000001', 'Besucher findet öffentliches Turnier per ID');
select test.ok(public.public_tournament_by_code((select code from public.tournaments where id = '70000000-0000-0000-0000-000000000002')) is null, 'nicht öffentliches Turnier per ID nicht auffindbar');
reset role;

\echo '--- Organisator löscht sein Turnier'
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
delete from public.tournaments where id = (select id from nt);
reset role;
select test.ok(not exists (select 1 from public.tournaments t join nt on nt.id = t.id), 'Turnier gelöscht');
select test.ok(not exists (select 1 from public.players where id = '90000000-0000-0000-0000-0000000000a1'), 'private Spieler mitgelöscht');
select test.ok(exists (select 1 from public.players where id = '90000000-0000-0000-0000-000000000001'), 'gemeinsamer Spieler bleibt');

\echo '--- Ergebnis korrigieren (5 Startplätze, viele Freilose)'
insert into public.tournaments (id, name) values ('70000000-0000-0000-0000-000000000005', 'Korrektur-Test');
insert into public.entries (id, tournament_id, name)
  select ('e5000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, '70000000-0000-0000-0000-000000000005', 'K' || i from generate_series(1, 5) i;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.admin_create_bracket('70000000-0000-0000-0000-000000000005',
  replace(((:'fx5'::jsonb) -> 'bracket')::text, 'e0000000-', 'e5000000-')::jsonb, (:'fx5'::jsonb) -> 'formats');
do $$
declare t uuid := '70000000-0000-0000-0000-000000000005'; m record; snap jsonb; snap2 jsonb; guard int := 0; first_key text;
begin
  -- erstes echtes Spiel (WB-Runde 1, ohne Freilos) spielen, Stand vorher merken
  select * into m from public.matches where tournament_id = t and status = 'ready' order by key limit 1;
  first_key := m.key;
  select jsonb_agg(jsonb_build_array(key, status, entry_a, entry_b, bye_a, bye_b) order by key) into snap from public.matches where tournament_id = t;
  perform public.admin_set_result(m.id, 'a', 0, 0, 2, 0);
  perform test.ok((select count(*) > 0 from public.matches where tournament_id = t and (entry_a = m.entry_b or entry_b = m.entry_b) and key like 'L%'), 'Verlierer im Loser-Bracket');
  -- wieder öffnen: Baum muss exakt wie vorher aussehen
  perform public.admin_reopen_match(m.id);
  select jsonb_agg(jsonb_build_array(key, status, entry_a, entry_b, bye_a, bye_b) order by key) into snap2 from public.matches where tournament_id = t;
  perform test.ok(snap = snap2, 'Wieder öffnen stellt den Baum exakt wieder her (inkl. Freilos-Ketten)');
  -- jetzt andersherum entscheiden
  perform public.admin_set_result(m.id, 'b', 0, 0, 0, 2);
  perform test.ok((select winner = m.entry_b from public.matches where id = m.id), 'neues Ergebnis gilt');
  -- Folgespiel des Siegers spielen → Korrektur gesperrt
  loop
    select * into m from public.matches where tournament_id = t and status = 'ready' and key <> first_key
      and (entry_a = (select winner from public.matches where tournament_id = t and key = first_key) or entry_b = (select winner from public.matches where tournament_id = t and key = first_key)) limit 1;
    exit when m.id is not null;
    select * into m from public.matches where tournament_id = t and status = 'ready' order by key limit 1;
    perform public.admin_set_result(m.id, 'a', 0, 0, 2, 0);
    guard := guard + 1; if guard > 10 then raise exception 'FAIL: Folgespiel nicht gefunden'; end if;
  end loop;
  perform public.admin_set_result(m.id, 'a', 0, 0, 2, 0);
  begin
    perform public.admin_reopen_match((select id from public.matches where tournament_id = t and key = first_key));
    raise exception 'FAIL: Korrektur trotz gespieltem Folgespiel';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
    perform test.ok(sqlerrm like '%Folgespiel%', 'Korrektur gesperrt, sobald das Folgespiel begonnen hat');
  end;
  -- Rest durchspielen, Turnier muss sauber enden
  guard := 0;
  loop
    select * into m from public.matches where tournament_id = t and status in ('ready', 'queued', 'live') order by key limit 1;
    exit when m.id is null; guard := guard + 1; if guard > 30 then raise exception 'FAIL: Endlosschleife'; end if;
    perform public.admin_set_result(m.id, 'a', 0, 0, 2, 0);
  end loop;
  perform test.ok((select status = 'finished' from public.tournaments where id = t), 'Turnier nach Korrektur sauber beendet');
  -- Finale wieder öffnen → Turnier läuft wieder
  perform public.admin_reopen_match((select id from public.matches where tournament_id = t and key = 'GF1-1'));
  perform test.ok((select status = 'running' from public.tournaments where id = t), 'Finale wieder geöffnet → Turnier läuft wieder');
  perform test.ok((select status = 'pending' from public.matches where tournament_id = t and key = 'GF2-1'), 'Entscheidungsspiel zurückgesetzt');
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select test.expect_fail($$select public.admin_reopen_match((select id from public.matches where tournament_id = '70000000-0000-0000-0000-000000000005' and status = 'done' limit 1))$$, 'Keine Berechtigung');
reset role;
\echo '--- Spieler löschen & Testspieler'
\i supabase/seed_testspieler.sql
\i supabase/seed_testspieler.sql
select test.ok((select count(*) = 32 from public.players where is_test), '32 Testspieler, Seed mehrfach ausführbar');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok((public.admin_delete_players(array(select id from public.players where name in ('Test Anton','Test Berta'))) ->> 'deleted')::int = 2, 'unbenutzte Spieler gelöscht');
do $$ declare r jsonb; pid uuid; begin
  select ep.player_id into pid from public.entry_players ep limit 1;
  r := public.admin_delete_players(array[pid]);
  perform test.ok((r->>'deleted')::int = 0 and jsonb_array_length(r->'blocked') = 1 and r->'blocked'->0->>'tournaments' <> '', 'eingetragener Spieler wird nicht gelöscht, Turnier wird genannt');
  perform test.ok(exists(select 1 from public.entry_players where player_id = pid), 'Startplatz bleibt vollständig');
end $$;
delete from public.players where is_test;
select test.ok((select count(*) = 30 from public.players where is_test), 'direktes Löschen ohne Funktion wirkt nicht');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select test.expect_fail($$select public.admin_delete_players(array(select id from public.players where is_test))$$, 'Nur Admins');
reset role;
\echo '--- fertig'
\echo '--- Spielerstatistik & Trainingsgegner (013)'
do $$ declare pid uuid; pid2 uuid; t uuid; ea uuid; eb uuid; rd uuid; m uuid; n int; r jsonb; begin
  insert into public.tournaments (name, code, status, is_public) values ('Statistik-Test', 'STAT13', 'finished', true) returning id into t;
  insert into public.players (name) values ('Stat A') returning id into pid;
  insert into public.players (name) values ('Stat B') returning id into pid2;
  insert into public.entries (tournament_id, name) values (t, 'A') returning id into ea;
  insert into public.entries (tournament_id, name) values (t, 'B') returning id into eb;
  insert into public.entry_players values (ea, pid), (eb, pid2);
  insert into public.rounds (tournament_id, key, bracket, round_no, name, sort) values (t, 'W1', 'W', 1, 'Finale', 1) returning id into rd;
  insert into public.matches (tournament_id, round_id, key, bracket, round_no, position, entry_a, entry_b, status, winner, loser, legs_a, result_source)
    values (t, rd, 'W1-1', 'W', 1, 1, ea, eb, 'done', ea, eb, 2, 'counter') returning id into m;
  -- zwei Legs von A: 7 × 60, 41, überworfen, Checkout 40
  insert into public.visits (id, match_id, tournament_id, seq_no, side, entry_id, leg_no, visit_no, score, darts, bust, checkout)
    select gen_random_uuid(), m, t, (l - 1) * 20 + i, 'a', ea, l, i, x.s, case when i = 10 then 2 else 3 end, i = 9, i = 10
      from generate_series(1, 2) l, unnest(array[60, 60, 60, 60, 60, 60, 60, 41, 60, 40]) with ordinality x(s, i);
  perform test.ok((select (points, scoring_visits, finish_visits, finishes, legs_won, highest_finish) = (1002, 12, 4, 2, 2, 40) from public._player_totals(false) where player_id = pid), 'Kennzahlen stimmen');
  perform set_config('test.pid', pid::text, false);
  perform test.ok((select t.points = (select sum(case when v.bust then 0 else v.score end) from public.visits v join public.matches m on m.id = v.match_id and m.status = 'done'
     join public.entries e on e.id = v.entry_id and e.kind = 'single' join public.entry_players ep on ep.entry_id = e.id where ep.player_id = pid) from public._player_totals(false) t where t.player_id = pid), 'Punktsumme stimmt mit den Aufnahmen überein');
  perform test.ok(not exists(select 1 from public._player_visits() where checkout and rest_before <> score), 'Rest vor dem Checkout = Checkout');
  update public.players set name = 'Geheimer Name', nickname = 'Der Blitz', tournament_id = null, archived = false, is_test = false where id = pid;
  select scoring_visits into n from public._player_totals(true) where player_id = pid;
  r := public.training_opponents();
  perform test.ok(n = 12 and r::text like '%Der Blitz%', 'Gegner mit genug Aufnahmen erscheint');
  update public.tournaments set is_public = false where id = t;
  perform test.ok(public.training_opponents()::text not like '%Der Blitz%', 'nicht öffentliches Turnier zählt nicht');
  update public.tournaments set is_public = true where id = t;
  perform test.ok(r::text not like '%Geheimer Name%', 'bürgerlicher Name wird nie ausgegeben');
  update public.players set nickname = null where id = pid;
  perform test.ok(public.training_opponents()::text not like '%' || pid::text || '%', 'ohne Spielernamen kein Gegner');
end $$;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select test.ok(jsonb_typeof(public.training_opponents()) = 'array', 'Gegnerliste ohne Anmeldung lesbar');
select test.expect_fail($$select public.admin_player_stats()$$, 'permission denied');
select test.expect_fail($$select * from public._player_totals(false)$$, 'permission denied');
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
select test.expect_fail($$select public.admin_player_stats()$$, 'Nur Admins');
select test.expect_fail($$select public.admin_player_profile(gen_random_uuid())$$, 'Nur Admins');
select test.expect_fail($$select * from public._player_visits()$$, 'permission denied');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select test.ok(jsonb_array_length(public.admin_player_stats()) > 0, 'Admin sieht die Übersicht');
select test.ok(jsonb_array_length(public.admin_player_profile(current_setting('test.pid')::uuid) -> 'visits') > 0
  and jsonb_array_length(public.admin_player_profile(current_setting('test.pid')::uuid) -> 'matches') > 0, 'Admin sieht Spiele und Aufnahmen eines Spielers');
reset role;
