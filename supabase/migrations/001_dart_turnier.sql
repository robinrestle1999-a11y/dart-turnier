-- =====================================================================
-- Dart-Turnier – Datenbank-Schema für Supabase
-- Einmal komplett im SQL-Editor des Supabase-Projekts ausführen.
--
-- Rollen
--   * Admin (Turnierleitung): angemeldeter Benutzer mit Eintrag in admins.
--   * Counter: kein Login. Jede Scheibe hat einen geheimen Token (QR-Code).
--     Counter schreiben ausschließlich über die Funktionen counter_* , die
--     den Token prüfen. Direkter Tabellenzugriff ist für sie gesperrt.
--   * Besucher: kein Login, nur lesen (Turniere mit is_public = true).
--
-- Grundprinzip: Jede Aufnahme wird als eigene Zeile gespeichert (visits).
-- Spielstände, Ergebnisse und Statistiken werden daraus berechnet.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9._-]{2,32}$'),
  display_name text,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid() and active)
$$;

-- ---------------------------------------------------------------------
-- Spieler (zentral, turnierübergreifend)
-- ---------------------------------------------------------------------
create table if not exists public.players (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  nickname    text,
  birth_year  int check (birth_year between 1900 and 2100),
  walkon_song text,
  notes       text,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Turniere
-- ---------------------------------------------------------------------
create table if not exists public.tournaments (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0),
  event_date        date,
  status            text not null default 'draft' check (status in ('draft', 'checkin', 'running', 'finished')),
  format            text not null default 'double_ko' check (format in ('ko', 'double_ko')),
  start_score       int  not null default 501 check (start_score in (101, 170, 201, 301, 501, 701, 901, 1001)),
  out_mode          text not null default 'double' check (out_mode in ('double', 'single', 'master')),
  input_mode        text not null default 'visit' check (input_mode in ('visit', 'dart')),
  grand_final_reset boolean not null default true,
  third_place       boolean not null default false,
  seeding           text not null default 'random' check (seeding in ('random', 'manual')),
  ask_double_darts  boolean not null default false,   -- „Darts aufs Doppel“ abfragen (Checkout-Quote)
  is_public         boolean not null default true,    -- für Besucher sichtbar
  created_at        timestamptz not null default now()
);

-- Startplätze: Einzelspieler oder Team. Statistik läuft je Startplatz.
create table if not exists public.entries (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  kind          text not null default 'single' check (kind in ('single', 'team')),
  name          text not null check (length(trim(name)) > 0),
  seed          int check (seed > 0),
  checked_in    boolean not null default false,
  withdrawn     boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists entries_t_idx on public.entries(tournament_id);

create table if not exists public.entry_players (
  entry_id  uuid not null references public.entries(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  primary key (entry_id, player_id)
);

-- Runden mit Spielformat („first to“). sets_to_win = 0: ohne Sätze.
create table if not exists public.rounds (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  key           text not null,
  bracket       text not null check (bracket in ('W', 'L', 'GF', 'P3')),
  round_no      int  not null,
  name          text not null,
  sort          int  not null,           -- Anzeige-Reihenfolge
  sched         int  not null default 0, -- Spielreihenfolge für die Warteschlange
  sets_to_win   int  not null default 0 check (sets_to_win between 0 and 9),
  legs_to_win   int  not null default 2 check (legs_to_win between 1 and 15),
  unique (tournament_id, key)
);

-- Scheiben
create table if not exists public.boards (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  number        int  not null check (number > 0),
  name          text,
  active        boolean not null default true,
  unique (tournament_id, number)
);
-- Geheime Zugangscodes getrennt, damit sie nie über Lese-Rechte oder Echtzeit nach außen gelangen
create table if not exists public.board_tokens (
  board_id   uuid primary key references public.boards(id) on delete cascade,
  token      text not null unique default encode(gen_random_bytes(16), 'hex'),
  created_at timestamptz not null default now()
);

-- Spiele. Verknüpfungen über den Schlüssel (z. B. „W2-3“) innerhalb des Turniers.
create table if not exists public.matches (
  id             uuid primary key default gen_random_uuid(),
  tournament_id  uuid not null references public.tournaments(id) on delete cascade,
  round_id       uuid not null references public.rounds(id) on delete cascade,
  key            text not null,
  bracket        text not null,
  round_no       int  not null,
  position       int  not null,
  entry_a        uuid references public.entries(id) on delete set null,
  entry_b        uuid references public.entries(id) on delete set null,
  bye_a          boolean not null default false,
  bye_b          boolean not null default false,
  winner_to_key  text, winner_to_slot text check (winner_to_slot in ('a', 'b')),
  loser_to_key   text, loser_to_slot  text check (loser_to_slot in ('a', 'b')),
  reset_key      text,                    -- Grand Final: Entscheidungsspiel
  conditional    boolean not null default false,
  status         text not null default 'pending'
                 check (status in ('pending', 'ready', 'queued', 'live', 'done', 'bye', 'skipped')),
  board_id       uuid references public.boards(id) on delete set null,
  sets_to_win    int,                     -- Format, festgeschrieben beim Spielstart
  legs_to_win    int,
  first_starter  text check (first_starter in ('a', 'b')),
  sets_a int not null default 0, sets_b int not null default 0,
  legs_a int not null default 0, legs_b int not null default 0,   -- Legs im aktuellen Satz bzw. im Spiel
  legs_total_a int not null default 0, legs_total_b int not null default 0,
  winner         uuid references public.entries(id) on delete set null,
  loser          uuid references public.entries(id) on delete set null,
  result_source  text check (result_source in ('counter', 'admin', 'walkover', 'bye')),
  queued_at      timestamptz,
  started_at     timestamptz,
  finished_at    timestamptz,
  updated_at     timestamptz not null default now(),
  unique (tournament_id, key)
);
create index if not exists matches_t_idx on public.matches(tournament_id);
create index if not exists matches_board_idx on public.matches(board_id) where status in ('queued', 'live');

-- Aufnahmen. id und seq_no erzeugt das Tablet → doppelt gesendete Aufnahmen werden erkannt.
create table if not exists public.visits (
  id              uuid primary key,
  match_id        uuid not null references public.matches(id) on delete cascade,
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  seq_no          int  not null check (seq_no > 0),
  side            text not null check (side in ('a', 'b')),
  entry_id        uuid references public.entries(id) on delete set null,
  set_no          int  not null default 1,
  leg_no          int  not null default 1,
  visit_no        int  not null default 1,     -- Aufnahme-Nr. im Leg je Seite (für First-9)
  score           int  not null check (score between 0 and 180),
  darts           int  not null default 3 check (darts between 1 and 3),
  bust            boolean not null default false,
  checkout        boolean not null default false,
  darts_on_double int check (darts_on_double between 0 and 3),
  created_at      timestamptz not null default now(),
  unique (match_id, seq_no)
);
create index if not exists visits_t_idx on public.visits(tournament_id);

-- ---------------------------------------------------------------------
-- Zeilenrechte (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.admins        enable row level security;
alter table public.players       enable row level security;
alter table public.tournaments   enable row level security;
alter table public.entries       enable row level security;
alter table public.entry_players enable row level security;
alter table public.rounds        enable row level security;
alter table public.boards        enable row level security;
alter table public.board_tokens  enable row level security;
alter table public.matches       enable row level security;
alter table public.visits        enable row level security;

create or replace function public.t_visible(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.tournaments where id = t and is_public)
$$;

drop policy if exists admins_sel on public.admins;
create policy admins_sel on public.admins for select using (public.is_admin());

drop policy if exists players_adm on public.players;
create policy players_adm on public.players for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists tok_adm on public.board_tokens;
create policy tok_adm on public.board_tokens for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists ep_adm on public.entry_players;
create policy ep_adm on public.entry_players for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists t_sel on public.tournaments;
create policy t_sel on public.tournaments for select using (is_public or public.is_admin());
drop policy if exists t_adm on public.tournaments;
create policy t_adm on public.tournaments for all using (public.is_admin()) with check (public.is_admin());

do $$ declare t text; begin
  foreach t in array array['entries', 'rounds', 'boards', 'matches', 'visits'] loop
    execute format('drop policy if exists %1$s_sel on public.%1$s', t);
    execute format('create policy %1$s_sel on public.%1$s for select using (public.t_visible(tournament_id))', t);
    execute format('drop policy if exists %1$s_adm on public.%1$s', t);
    execute format('create policy %1$s_adm on public.%1$s for all using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;
grant select on public.tournaments, public.entries, public.rounds, public.boards, public.matches, public.visits to anon, authenticated;
grant select, insert, update, delete on public.players, public.tournaments, public.entries, public.entry_players,
  public.rounds, public.boards, public.board_tokens, public.matches, public.visits to authenticated;
grant select on public.admins to authenticated;
revoke all on public.board_tokens, public.players, public.entry_players, public.admins from anon;

-- ---------------------------------------------------------------------
-- Turnierbaum fortschreiben (gleiche Regeln wie js/engine/bracket.js)
-- ---------------------------------------------------------------------

-- Spiel mit zwei belegten Plätzen: spielbereit, oder bei Freilos sofort auflösen
create or replace function public._try_resolve(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches; w uuid;
begin
  select * into m from public.matches where id = p_match for update;
  if m.status <> 'pending' then return; end if;
  if not ((m.entry_a is not null or m.bye_a) and (m.entry_b is not null or m.bye_b)) then return; end if;
  if m.bye_a or m.bye_b then
    w := case when m.bye_a then m.entry_b else m.entry_a end;   -- kann null sein (Freilos gegen Freilos)
    update public.matches set status = 'bye', winner = w, loser = null, result_source = 'bye', finished_at = now(), updated_at = now()
     where id = m.id;
    perform public._forward(m.id, w, null);
  else
    update public.matches set status = 'ready', updated_at = now() where id = m.id;
  end if;
end $$;

-- Startplatz (oder Freilos, wenn p_entry null) in einen Platz eines Folgespiels setzen
create or replace function public._place(p_tournament uuid, p_key text, p_slot text, p_entry uuid) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid;
begin
  if p_key is null then return; end if;
  if p_slot = 'a' then
    update public.matches set entry_a = p_entry, bye_a = (p_entry is null), updated_at = now()
     where tournament_id = p_tournament and key = p_key returning id into tid;
  else
    update public.matches set entry_b = p_entry, bye_b = (p_entry is null), updated_at = now()
     where tournament_id = p_tournament and key = p_key returning id into tid;
  end if;
  if tid is not null then perform public._try_resolve(tid); end if;
end $$;

create or replace function public._forward(p_match uuid, p_winner uuid, p_loser uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match;
  if m.reset_key is not null then
    -- Grand Final: gewinnt der Loser-Bracket-Spieler (Platz b), gibt es ein Entscheidungsspiel
    if p_winner is not null and p_winner = m.entry_b then
      update public.matches set entry_a = m.entry_a, entry_b = m.entry_b, status = 'ready', updated_at = now()
       where tournament_id = m.tournament_id and key = m.reset_key;
    else
      update public.matches set status = 'skipped', updated_at = now()
       where tournament_id = m.tournament_id and key = m.reset_key;
    end if;
    return;
  end if;
  perform public._place(m.tournament_id, m.winner_to_key, m.winner_to_slot, p_winner);
  if m.loser_to_key is not null then
    perform public._place(m.tournament_id, m.loser_to_key, m.loser_to_slot, p_loser);
  end if;
end $$;

-- Spielstand aus den Aufnahmen neu berechnen (Sätze/Legs, Sieger)
create or replace function public._recalc(p_match uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  m public.matches; v record;
  sa int := 0; sb int := 0; la int := 0; lb int := 0; ta int := 0; tb int := 0; win text := null;
begin
  select * into m from public.matches where id = p_match for update;
  for v in select side from public.visits where match_id = p_match and checkout order by seq_no loop
    exit when win is not null;
    if v.side = 'a' then la := la + 1; ta := ta + 1; else lb := lb + 1; tb := tb + 1; end if;
    if coalesce(m.sets_to_win, 0) > 0 then
      if la >= m.legs_to_win then sa := sa + 1; la := 0; lb := 0; end if;
      if lb >= m.legs_to_win then sb := sb + 1; la := 0; lb := 0; end if;
      if sa >= m.sets_to_win then win := 'a'; elsif sb >= m.sets_to_win then win := 'b'; end if;
    else
      if la >= m.legs_to_win then win := 'a'; elsif lb >= m.legs_to_win then win := 'b'; end if;
    end if;
  end loop;
  update public.matches set sets_a = sa, sets_b = sb, legs_a = la, legs_b = lb, legs_total_a = ta, legs_total_b = tb, updated_at = now()
   where id = p_match;
  return win;
end $$;

-- Freie Scheiben mit den nächsten spielbereiten Spielen belegen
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
     order by r.sched, mt.position limit 1 for update of mt skip locked;
    exit when nm is null;
    update public.matches set status = 'queued', board_id = b.id, queued_at = now(), updated_at = now() where id = nm;
  end loop;
end $$;

-- Ergebnis festschreiben und weiterziehen
create or replace function public._finish(p_match uuid, p_winner_side text, p_source text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches; w uuid; l uuid; tst text;
begin
  select * into m from public.matches where id = p_match for update;
  w := case when p_winner_side = 'a' then m.entry_a else m.entry_b end;
  l := case when p_winner_side = 'a' then m.entry_b else m.entry_a end;
  update public.matches set status = 'done', winner = w, loser = l, result_source = p_source,
         finished_at = now(), updated_at = now() where id = p_match;
  perform public._forward(p_match, w, l);
  select status into tst from public.tournaments where id = m.tournament_id;
  if tst = 'running' then perform public._assign_boards(m.tournament_id); end if;
  if not exists (select 1 from public.matches where tournament_id = m.tournament_id and status not in ('done', 'bye', 'skipped')) then
    update public.tournaments set status = 'finished' where id = m.tournament_id;
  end if;
end $$;

revoke all on function public._try_resolve(uuid), public._place(uuid, text, text, uuid), public._forward(uuid, uuid, uuid),
  public._recalc(uuid), public._assign_boards(uuid), public._finish(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Funktionen für die Turnierleitung
-- ---------------------------------------------------------------------

-- Turnierbaum anlegen (Aufbau kommt aus js/engine/bracket.js)
create or replace function public.admin_create_bracket(p_tournament uuid, p_bracket jsonb, p_formats jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb; m jsonb; rid uuid; mid uuid;
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  if exists (select 1 from public.matches where tournament_id = p_tournament and status in ('live', 'done')) then
    raise exception 'Das Turnier hat bereits gespielte Spiele – der Baum kann nicht neu erzeugt werden.';
  end if;
  delete from public.matches where tournament_id = p_tournament;
  delete from public.rounds where tournament_id = p_tournament;
  for r in select * from jsonb_array_elements(p_bracket -> 'rounds') loop
    insert into public.rounds (tournament_id, key, bracket, round_no, name, sort, sched, sets_to_win, legs_to_win)
    values (p_tournament, r ->> 'key', r ->> 'bracket', (r ->> 'round_no')::int, r ->> 'name', (r ->> 'order')::int,
            coalesce((r ->> 'sched')::int, 0),
            coalesce((p_formats -> (r ->> 'key') ->> 'sets')::int, 0), coalesce((p_formats -> (r ->> 'key') ->> 'legs')::int, 2));
  end loop;
  for m in select * from jsonb_array_elements(p_bracket -> 'matches') loop
    select id into rid from public.rounds where tournament_id = p_tournament and key = m ->> 'round_key';
    insert into public.matches (tournament_id, round_id, key, bracket, round_no, position,
      entry_a, entry_b, bye_a, bye_b, winner_to_key, winner_to_slot, loser_to_key, loser_to_slot, reset_key, conditional)
    values (p_tournament, rid, m ->> 'key', m ->> 'bracket', (m ->> 'round_no')::int, (m ->> 'position')::int,
      nullif(m -> 'a' ->> 'entry', '')::uuid, nullif(m -> 'b' ->> 'entry', '')::uuid,
      coalesce((m -> 'a' ->> 'bye')::boolean, false), coalesce((m -> 'b' ->> 'bye')::boolean, false),
      m -> 'winner_to' ->> 'match', m -> 'winner_to' ->> 'slot', m -> 'loser_to' ->> 'match', m -> 'loser_to' ->> 'slot',
      m ->> 'reset_match', coalesce((m ->> 'conditional')::boolean, false));
  end loop;
  for mid in select id from public.matches where tournament_id = p_tournament order by key loop
    perform public._try_resolve(mid);
  end loop;
end $$;

-- Turnier starten: Scheiben belegen
create or replace function public.admin_start_tournament(p_tournament uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  if not exists (select 1 from public.matches where tournament_id = p_tournament) then raise exception 'Erst den Turnierbaum erzeugen.'; end if;
  update public.tournaments set status = 'running' where id = p_tournament;
  perform public._assign_boards(p_tournament);
end $$;

create or replace function public.admin_assign_boards(p_tournament uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  perform public._assign_boards(p_tournament);
end $$;

-- Spiel einer Scheibe zuweisen oder von ihr nehmen (p_board null)
create or replace function public.admin_set_board(p_match uuid, p_board uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.status not in ('ready', 'queued') then raise exception 'Nur wartende Spiele können verschoben werden.'; end if;
  update public.matches set board_id = p_board, status = case when p_board is null then 'ready' else 'queued' end,
         queued_at = case when p_board is null then null else now() end, updated_at = now() where id = p_match;
end $$;

-- Ergebnis von Hand eintragen (Notfall, Aufgabe, Nichtantreten)
create or replace function public.admin_set_result(p_match uuid, p_winner_side text, p_sets_a int, p_sets_b int, p_legs_a int, p_legs_b int, p_walkover boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  select * into m from public.matches where id = p_match for update;
  if m.status not in ('ready', 'queued', 'live') then raise exception 'Für dieses Spiel kann kein Ergebnis eingetragen werden (%).', m.status; end if;
  if p_winner_side not in ('a', 'b') then raise exception 'Sieger fehlt.'; end if;
  update public.matches set sets_a = coalesce(p_sets_a, 0), sets_b = coalesce(p_sets_b, 0),
         legs_a = coalesce(p_legs_a, 0), legs_b = coalesce(p_legs_b, 0),
         legs_total_a = coalesce(p_legs_a, 0), legs_total_b = coalesce(p_legs_b, 0) where id = p_match;
  perform public._finish(p_match, p_winner_side, case when p_walkover then 'walkover' else 'admin' end);
end $$;

-- Format einer Runde ändern. Gilt für alle Spiele dieser Runde, die noch nicht begonnen haben.
create or replace function public.admin_set_round_format(p_round uuid, p_sets int, p_legs int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  update public.rounds set sets_to_win = p_sets, legs_to_win = p_legs where id = p_round;
  select count(*) into n from public.matches where round_id = p_round and status in ('live', 'done');
  return n;   -- Anzahl Spiele, die das alte Format behalten
end $$;

-- Neuer Zugangscode für eine Scheibe (alter QR-Code wird ungültig)
create or replace function public.admin_rotate_board_token(p_board uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text := encode(gen_random_bytes(16), 'hex');
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  insert into public.board_tokens (board_id, token) values (p_board, t)
  on conflict (board_id) do update set token = excluded.token, created_at = now();
  return t;
end $$;

-- Neue Scheibe bekommt automatisch einen Zugangscode
create or replace function public._board_token() returns trigger
language plpgsql security definer set search_path = public as $$
begin insert into public.board_tokens (board_id) values (new.id) on conflict do nothing; return new; end $$;
drop trigger if exists boards_token on public.boards;
create trigger boards_token after insert on public.boards for each row execute function public._board_token();

-- ---------------------------------------------------------------------
-- Funktionen für die Counter (Token statt Login)
-- ---------------------------------------------------------------------
create or replace function public._board_by_token(p_token text) returns public.boards
language plpgsql stable security definer set search_path = public as $$
declare b public.boards;
begin
  select bo.* into b from public.boards bo join public.board_tokens tk on tk.board_id = bo.id where tk.token = p_token;
  if b.id is null then raise exception 'Ungültiger QR-Code – bitte bei der Turnierleitung melden.' using errcode = 'P0001'; end if;
  if not b.active then raise exception 'Diese Scheibe ist deaktiviert.'; end if;
  return b;
end $$;
revoke all on function public._board_by_token(text) from public, anon, authenticated;

-- Alles, was der Counter einer Scheibe braucht
create or replace function public.counter_state(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare b public.boards; t public.tournaments; m public.matches; r public.rounds; res jsonb;
begin
  b := public._board_by_token(p_token);
  select * into t from public.tournaments where id = b.tournament_id;
  select * into m from public.matches where board_id = b.id and status in ('live', 'queued')
   order by (status = 'live') desc, queued_at limit 1;
  res := jsonb_build_object(
    'board', jsonb_build_object('id', b.id, 'number', b.number, 'name', b.name),
    'tournament', jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status, 'start_score', t.start_score,
      'out_mode', t.out_mode, 'input_mode', t.input_mode, 'ask_double_darts', t.ask_double_darts),
    'match', null);
  if m.id is not null then
    select * into r from public.rounds where id = m.round_id;
    res := res || jsonb_build_object('match', jsonb_build_object(
      'id', m.id, 'key', m.key, 'status', m.status, 'round', r.name,
      'sets_to_win', coalesce(m.sets_to_win, r.sets_to_win), 'legs_to_win', coalesce(m.legs_to_win, r.legs_to_win),
      'first_starter', m.first_starter,
      'a', (select jsonb_build_object('id', e.id, 'name', e.name) from public.entries e where e.id = m.entry_a),
      'b', (select jsonb_build_object('id', e.id, 'name', e.name) from public.entries e where e.id = m.entry_b),
      'visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'seq_no', v.seq_no, 'side', v.side, 'score', v.score,
          'darts', v.darts, 'bust', v.bust, 'checkout', v.checkout, 'darts_on_double', v.darts_on_double) order by v.seq_no)
          from public.visits v where v.match_id = m.id), '[]'::jsonb)));
  end if;
  return res;
end $$;

-- Spiel beginnen: Anwurf festlegen, Format festschreiben
create or replace function public.counter_start(p_token text, p_match uuid, p_first text) returns void
language plpgsql security definer set search_path = public as $$
declare b public.boards; m public.matches; r public.rounds;
begin
  b := public._board_by_token(p_token);
  select * into m from public.matches where id = p_match for update;
  if m.board_id is distinct from b.id then raise exception 'Dieses Spiel ist nicht dieser Scheibe zugeteilt.'; end if;
  if m.status = 'live' then return; end if;   -- schon gestartet (z. B. doppelt gesendet)
  if m.status <> 'queued' then raise exception 'Spiel kann nicht gestartet werden (%).', m.status; end if;
  if p_first not in ('a', 'b') then raise exception 'Anwurf fehlt.'; end if;
  select * into r from public.rounds where id = m.round_id;
  update public.matches set status = 'live', first_starter = p_first, sets_to_win = r.sets_to_win, legs_to_win = r.legs_to_win,
         started_at = now(), updated_at = now() where id = p_match;
end $$;

-- Aufnahme speichern. Doppelt gesendete Aufnahmen (gleiche id) werden ignoriert.
create or replace function public.counter_visit(p_token text, p_visit jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.boards; m public.matches; vid uuid := (p_visit ->> 'id')::uuid; sc int := (p_visit ->> 'score')::int; existing uuid;
begin
  b := public._board_by_token(p_token);
  select * into m from public.matches where id = (p_visit ->> 'match_id')::uuid for update;
  if m.board_id is distinct from b.id then raise exception 'Dieses Spiel ist nicht dieser Scheibe zugeteilt.'; end if;
  select id into existing from public.visits where id = vid;
  if existing is not null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'sets_a', m.sets_a, 'sets_b', m.sets_b, 'legs_a', m.legs_a, 'legs_b', m.legs_b);
  end if;
  if m.status <> 'live' then raise exception 'Das Spiel läuft nicht (%).', m.status; end if;
  if sc in (163, 166, 169, 172, 173, 175, 176, 178, 179) then raise exception 'Punktzahl % ist nicht möglich.', sc; end if;
  if exists (select 1 from public.visits where match_id = m.id and seq_no = (p_visit ->> 'seq_no')::int) then
    raise exception 'Aufnahme-Nummer bereits vergeben – Spielstand wird neu geladen.' using errcode = 'P0002';
  end if;
  insert into public.visits (id, match_id, tournament_id, seq_no, side, entry_id, set_no, leg_no, visit_no, score, darts, bust, checkout, darts_on_double)
  values (vid, m.id, m.tournament_id, (p_visit ->> 'seq_no')::int, p_visit ->> 'side',
    case when p_visit ->> 'side' = 'a' then m.entry_a else m.entry_b end,
    coalesce((p_visit ->> 'set_no')::int, 1), coalesce((p_visit ->> 'leg_no')::int, 1), coalesce((p_visit ->> 'visit_no')::int, 1),
    sc, coalesce((p_visit ->> 'darts')::int, 3), coalesce((p_visit ->> 'bust')::boolean, false),
    coalesce((p_visit ->> 'checkout')::boolean, false), (p_visit ->> 'darts_on_double')::int);
  perform public._recalc(m.id);
  select * into m from public.matches where id = m.id;
  return jsonb_build_object('ok', true, 'sets_a', m.sets_a, 'sets_b', m.sets_b, 'legs_a', m.legs_a, 'legs_b', m.legs_b);
end $$;

-- Letzte Aufnahme zurücknehmen
create or replace function public.counter_undo(p_token text, p_match uuid, p_visit uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.boards; m public.matches; last uuid;
begin
  b := public._board_by_token(p_token);
  select * into m from public.matches where id = p_match for update;
  if m.board_id is distinct from b.id or m.status <> 'live' then raise exception 'Rücknahme nicht möglich.'; end if;
  select id into last from public.visits where match_id = p_match order by seq_no desc limit 1;
  if last is null then return; end if;
  if last <> p_visit then raise exception 'Nur die letzte Aufnahme kann zurückgenommen werden.'; end if;
  delete from public.visits where id = last;
  perform public._recalc(p_match);
end $$;

-- Spiel beenden: Server prüft anhand der Aufnahmen, ob wirklich ein Sieger feststeht
create or replace function public.counter_finish(p_token text, p_match uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.boards; m public.matches; win text;
begin
  b := public._board_by_token(p_token);
  select * into m from public.matches where id = p_match for update;
  if m.board_id is distinct from b.id then raise exception 'Dieses Spiel ist nicht dieser Scheibe zugeteilt.'; end if;
  if m.status = 'done' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if m.status <> 'live' then raise exception 'Das Spiel läuft nicht (%).', m.status; end if;
  win := public._recalc(p_match);
  if win is null then raise exception 'Laut Aufnahmen steht noch kein Sieger fest.'; end if;
  perform public._finish(p_match, win, 'counter');
  return jsonb_build_object('ok', true, 'winner_side', win);
end $$;

grant execute on function public.counter_state(text), public.counter_start(text, uuid, text), public.counter_visit(text, jsonb),
  public.counter_undo(text, uuid, uuid), public.counter_finish(text, uuid) to anon, authenticated;
grant execute on function public.is_admin(), public.t_visible(uuid) to anon, authenticated;
revoke execute on function public.admin_create_bracket(uuid, jsonb, jsonb), public.admin_start_tournament(uuid), public.admin_assign_boards(uuid),
  public.admin_set_board(uuid, uuid), public.admin_set_result(uuid, text, int, int, int, int, boolean), public.admin_set_round_format(uuid, int, int),
  public.admin_rotate_board_token(uuid) from public, anon;
grant execute on function public.admin_create_bracket(uuid, jsonb, jsonb), public.admin_start_tournament(uuid), public.admin_assign_boards(uuid),
  public.admin_set_board(uuid, uuid), public.admin_set_result(uuid, text, int, int, int, int, boolean), public.admin_set_round_format(uuid, int, int),
  public.admin_rotate_board_token(uuid) to authenticated;
revoke execute on function public.counter_state(text), public.counter_start(text, uuid, text), public.counter_visit(text, jsonb),
  public.counter_undo(text, uuid, uuid), public.counter_finish(text, uuid) from public;
grant execute on function public.counter_state(text), public.counter_start(text, uuid, text), public.counter_visit(text, jsonb),
  public.counter_undo(text, uuid, uuid), public.counter_finish(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Öffentliche Spielerangaben für Live-Ansicht und TV (ohne Geburtsjahr/Notizen)
-- ---------------------------------------------------------------------
create or replace function public.public_entry_members(p_tournament uuid) returns table (entry_id uuid, player_name text, nickname text, walkon_song text)
language sql stable security definer set search_path = public as $$
  select ep.entry_id, p.name, p.nickname, p.walkon_song
    from public.entry_players ep join public.players p on p.id = ep.player_id join public.entries e on e.id = ep.entry_id
   where e.tournament_id = p_tournament and public.t_visible(p_tournament)
$$;
grant execute on function public.public_entry_members(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Echtzeit: Änderungen an Spielen und Aufnahmen sofort an alle Ansichten
-- ---------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.matches; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.visits; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.rounds; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.tournaments; exception when duplicate_object then null; end;
  end if;
end $$;
