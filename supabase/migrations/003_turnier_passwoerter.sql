-- =====================================================================
-- 003 – Zugang je Turnier per Passwort, Vereins-Code, private Spieler
--
-- Rollen jetzt:
--   * Gesamt-Admin (Tabelle admins): alles, wie bisher.
--   * Turnierleitung: Gerät mit (anonymer) Supabase-Sitzung, das ein Turnier
--     mit dessen Passwort freigeschaltet hat → darf nur dieses Turnier verwalten.
--     Passwort ändern = Version erhöhen = alle bisherigen Freischaltungen ungültig.
--   * Neue Turniere anlegen: Gesamt-Admin oder wer den Vereins-Code kennt.
--   * Spieler: gemeinsame Datenbank (tournament_id null) + private Spieler eines
--     Turniers (tournament_id gesetzt). Geburtsjahr/Notizen nur für Gesamt-Admins
--     (eigene Tabelle player_details).
-- Voraussetzung in Supabase: „Allow anonymous sign-ins“ und „Allow new users to sign up“ an.
-- =====================================================================

-- ---------- Einstellungen (Vereins-Code) ----------
create table if not exists public.app_settings (
  id smallint primary key default 1 check (id = 1),
  create_code_hash text,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict do nothing;
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;

-- ---------- Turnier-Passwort ----------
alter table public.tournaments add column if not exists created_by uuid references auth.users(id) on delete set null;

-- Passwort getrennt von der Turnier-Tabelle: wird nie über Abfragen oder Echtzeit ausgeliefert
create table if not exists public.tournament_secrets (
  tournament_id    uuid primary key references public.tournaments(id) on delete cascade,
  password_hash    text not null,
  password_version int  not null default 1
);
alter table public.tournament_secrets enable row level security;
revoke all on public.tournament_secrets from anon, authenticated;

create table if not exists public.tournament_access (
  user_id       uuid not null references auth.users(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  version       int  not null,
  created_at    timestamptz not null default now(),
  primary key (user_id, tournament_id)
);
alter table public.tournament_access enable row level security;

create table if not exists public.unlock_attempts (
  id            bigserial primary key,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  user_id       uuid,
  at            timestamptz not null default now()
);
create index if not exists unlock_attempts_idx on public.unlock_attempts(tournament_id, at);
alter table public.unlock_attempts enable row level security;
revoke all on public.unlock_attempts from anon, authenticated;

-- Darf der aktuelle Benutzer dieses Turnier verwalten?
create or replace function public.can_manage(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.tournament_access a join public.tournament_secrets x on x.tournament_id = a.tournament_id
     where a.user_id = auth.uid() and a.tournament_id = t and a.version = x.password_version)
$$;

-- Verwaltet der Benutzer überhaupt irgendein Turnier? (für die gemeinsame Spielerdatenbank)
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.tournament_access a join public.tournament_secrets x on x.tournament_id = a.tournament_id
     where a.user_id = auth.uid() and a.version = x.password_version)
$$;

create or replace function public.t_visible(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage(t) or exists (select 1 from public.tournaments where id = t and is_public)
$$;

-- ---------- Spieler: privat je Turnier + Details nur für Admins ----------
alter table public.players add column if not exists tournament_id uuid references public.tournaments(id) on delete cascade;
create index if not exists players_t_idx on public.players(tournament_id);

create table if not exists public.player_details (
  player_id  uuid primary key references public.players(id) on delete cascade,
  birth_year int check (birth_year between 1900 and 2100),
  notes      text
);
alter table public.player_details enable row level security;
-- bisherige Angaben übernehmen
insert into public.player_details (player_id, birth_year, notes)
  select id, birth_year, notes from public.players where birth_year is not null or notes is not null
  on conflict (player_id) do nothing;
alter table public.players drop column if exists birth_year;
alter table public.players drop column if exists notes;

-- Spieler eines Startplatzes werden beim Löschen eines (privaten) Spielers mit entfernt
alter table public.entry_players drop constraint if exists entry_players_player_id_fkey;
alter table public.entry_players add constraint entry_players_player_id_fkey
  foreign key (player_id) references public.players(id) on delete cascade;

-- ---------- Zugriffsregeln neu ----------
drop policy if exists players_adm on public.players;
drop policy if exists players_sel on public.players;
drop policy if exists players_ins on public.players;
drop policy if exists players_upd on public.players;
drop policy if exists players_del on public.players;
create policy players_sel on public.players for select using (
  public.is_admin() or (tournament_id is null and public.is_manager()) or (tournament_id is not null and public.can_manage(tournament_id)));
create policy players_ins on public.players for insert with check (
  public.is_admin() or (tournament_id is not null and public.can_manage(tournament_id)));
create policy players_upd on public.players for update
  using (public.is_admin() or (tournament_id is not null and public.can_manage(tournament_id)))
  with check (public.is_admin() or (tournament_id is not null and public.can_manage(tournament_id)));
create policy players_del on public.players for delete using (
  public.is_admin() or (tournament_id is not null and public.can_manage(tournament_id)));

drop policy if exists pd_adm on public.player_details;
create policy pd_adm on public.player_details for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists tok_adm on public.board_tokens;
create policy tok_adm on public.board_tokens for all
  using (public.can_manage((select b.tournament_id from public.boards b where b.id = board_id)))
  with check (public.can_manage((select b.tournament_id from public.boards b where b.id = board_id)));

drop policy if exists ep_adm on public.entry_players;
create policy ep_adm on public.entry_players for all
  using (public.can_manage((select e.tournament_id from public.entries e where e.id = entry_id)))
  with check (
    public.can_manage((select e.tournament_id from public.entries e where e.id = entry_id))
    and exists (select 1 from public.players p join public.entries e on e.id = entry_id
                 where p.id = player_id and (p.tournament_id is null or p.tournament_id = e.tournament_id)));

drop policy if exists t_sel on public.tournaments;
create policy t_sel on public.tournaments for select using (is_public or public.can_manage(id));
drop policy if exists t_adm on public.tournaments;
drop policy if exists t_ins on public.tournaments;
drop policy if exists t_upd on public.tournaments;
drop policy if exists t_del on public.tournaments;
create policy t_ins on public.tournaments for insert with check (public.is_admin());   -- sonst über create_tournament()
create policy t_upd on public.tournaments for update using (public.can_manage(id)) with check (public.can_manage(id));
create policy t_del on public.tournaments for delete using (public.can_manage(id));

do $$ declare t text; begin
  foreach t in array array['entries', 'rounds', 'boards', 'matches', 'visits'] loop
    execute format('drop policy if exists %1$s_adm on public.%1$s', t);
    execute format('create policy %1$s_adm on public.%1$s for all using (public.can_manage(tournament_id)) with check (public.can_manage(tournament_id))', t);
  end loop;
end $$;

drop policy if exists ta_sel on public.tournament_access;
create policy ta_sel on public.tournament_access for select using (user_id = auth.uid() or public.is_admin());

grant select, insert, update, delete on public.player_details to authenticated;
grant select on public.tournament_access to authenticated;

-- ---------- Funktionen ----------
-- Turnierliste für die Anmeldung (nur Name/Datum/Status, auch ohne Sitzung)
create or replace function public.tournament_directory() returns table (id uuid, name text, event_date date, status text, has_password boolean)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.event_date, t.status, s.password_hash is not null
    from public.tournaments t left join public.tournament_secrets s on s.tournament_id = t.id
   where t.status <> 'finished' or t.event_date >= current_date - 60
   order by coalesce(t.event_date, current_date) desc, t.name
$$;

create or replace function public._check_password(p text) returns void language plpgsql immutable as $$
begin
  if p is null or length(p) < 6 then raise exception 'Das Passwort braucht mindestens 6 Zeichen.'; end if;
end $$;

-- Neues Turnier: Admin oder mit Vereins-Code
create or replace function public.create_tournament(p_code text, p_name text, p_date date, p_format text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Keine Sitzung – bitte Seite neu laden.'; end if;
  if not public.is_admin() then
    select create_code_hash into v_hash from public.app_settings where id = 1;
    if v_hash is null then raise exception 'Es ist noch kein Vereins-Code festgelegt – bitte einen Admin fragen.'; end if;
    if p_code is null or crypt(trim(p_code), v_hash) <> v_hash then raise exception 'Vereins-Code falsch.'; end if;
  end if;
  perform public._check_password(p_password);
  if coalesce(trim(p_name), '') = '' then raise exception 'Bitte einen Namen eingeben.'; end if;
  insert into public.tournaments (name, event_date, format, created_by)
  values (trim(p_name), p_date, coalesce(p_format, 'double_ko'), auth.uid())
  returning id into v_id;
  insert into public.tournament_secrets (tournament_id, password_hash) values (v_id, crypt(p_password, gen_salt('bf')));
  insert into public.tournament_access (user_id, tournament_id, version) values (auth.uid(), v_id, 1);
  return v_id;
end $$;

-- Turnier mit Passwort freischalten (mit Sperre gegen Durchprobieren).
-- Liefert 'ok' oder eine Fehlermeldung (kein raise, damit Fehlversuche gespeichert bleiben).
create or replace function public.unlock_tournament(p_tournament uuid, p_password text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t public.tournament_secrets; mine int; total int;
begin
  if auth.uid() is null then return 'Keine Sitzung – bitte Seite neu laden.'; end if;
  if not exists (select 1 from public.tournaments where id = p_tournament) then return 'Turnier nicht gefunden.'; end if;
  select * into t from public.tournament_secrets where tournament_id = p_tournament;
  select count(*) filter (where user_id = auth.uid()), count(*) into mine, total
    from public.unlock_attempts where tournament_id = p_tournament and at > now() - interval '10 minutes';
  if mine >= 5 or total >= 30 then return 'Zu viele Fehlversuche – bitte in 10 Minuten erneut versuchen.'; end if;
  if t.password_hash is null then return 'Für dieses Turnier ist kein Passwort vergeben – bitte einen Admin fragen.'; end if;
  if crypt(coalesce(p_password, ''), t.password_hash) <> t.password_hash then
    insert into public.unlock_attempts (tournament_id, user_id) values (p_tournament, auth.uid());
    return 'Passwort falsch.';
  end if;
  insert into public.tournament_access (user_id, tournament_id, version) values (auth.uid(), p_tournament, t.password_version)
  on conflict (user_id, tournament_id) do update set version = excluded.version, created_at = now();
  return 'ok';
end $$;

-- Passwort setzen/ändern: alle bisherigen Freischaltungen werden ungültig (außer der eigenen)
create or replace function public.set_tournament_password(p_tournament uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v int;
begin
  if not public.can_manage(p_tournament) then raise exception 'Keine Berechtigung.'; end if;
  perform public._check_password(p_password);
  insert into public.tournament_secrets (tournament_id, password_hash) values (p_tournament, crypt(p_password, gen_salt('bf')))
  on conflict (tournament_id) do update set password_hash = excluded.password_hash,
    password_version = public.tournament_secrets.password_version + 1
  returning password_version into v;
  if not public.is_admin() then
    insert into public.tournament_access (user_id, tournament_id, version) values (auth.uid(), p_tournament, v)
    on conflict (user_id, tournament_id) do update set version = excluded.version;
  end if;
  delete from public.unlock_attempts where tournament_id = p_tournament;
end $$;

-- Welche Turniere darf ich verwalten?
create or replace function public.my_tournaments() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.tournaments where public.can_manage(id)
$$;

-- Vereins-Code (nur Admins)
create or replace function public.admin_set_create_code(p_code text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung.'; end if;
  if p_code is null or length(trim(p_code)) < 4 then raise exception 'Der Vereins-Code braucht mindestens 4 Zeichen.'; end if;
  update public.app_settings set create_code_hash = crypt(trim(p_code), gen_salt('bf')), updated_at = now() where id = 1;
end $$;
create or replace function public.admin_create_code_set() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and (select create_code_hash is not null from public.app_settings where id = 1)
$$;

-- Hat das Turnier ein Passwort? (Hinweis in den Einstellungen)
create or replace function public.tournament_has_password(p_tournament uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_manage(p_tournament) and exists (select 1 from public.tournament_secrets where tournament_id = p_tournament)
$$;

-- ---------- Bestehende Verwaltungsfunktionen: Turnierleitung statt nur Admin ----------
create or replace function public.admin_create_bracket(p_tournament uuid, p_bracket jsonb, p_formats jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb; m jsonb; rid uuid; mid uuid;
begin
  if not public.can_manage(p_tournament) then raise exception 'Keine Berechtigung.'; end if;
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

create or replace function public.admin_start_tournament(p_tournament uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage(p_tournament) then raise exception 'Keine Berechtigung.'; end if;
  if not exists (select 1 from public.matches where tournament_id = p_tournament) then raise exception 'Erst den Turnierbaum erzeugen.'; end if;
  update public.tournaments set status = 'running' where id = p_tournament;
  perform public._assign_boards(p_tournament);
end $$;

create or replace function public.admin_assign_boards(p_tournament uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage(p_tournament) then raise exception 'Keine Berechtigung.'; end if;
  perform public._assign_boards(p_tournament);
end $$;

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
         queued_at = case when p_board is null then null else now() end, updated_at = now() where id = p_match;
end $$;

create or replace function public.admin_set_result(p_match uuid, p_winner_side text, p_sets_a int, p_sets_b int, p_legs_a int, p_legs_b int, p_walkover boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare m public.matches;
begin
  select * into m from public.matches where id = p_match for update;
  if m.id is null or not public.can_manage(m.tournament_id) then raise exception 'Keine Berechtigung.'; end if;
  if m.status not in ('ready', 'queued', 'live') then raise exception 'Für dieses Spiel kann kein Ergebnis eingetragen werden (%).', m.status; end if;
  if p_winner_side not in ('a', 'b') then raise exception 'Sieger fehlt.'; end if;
  update public.matches set sets_a = coalesce(p_sets_a, 0), sets_b = coalesce(p_sets_b, 0),
         legs_a = coalesce(p_legs_a, 0), legs_b = coalesce(p_legs_b, 0),
         legs_total_a = coalesce(p_legs_a, 0), legs_total_b = coalesce(p_legs_b, 0) where id = p_match;
  perform public._finish(p_match, p_winner_side, case when p_walkover then 'walkover' else 'admin' end);
end $$;

create or replace function public.admin_set_round_format(p_round uuid, p_sets int, p_legs int) returns int
language plpgsql security definer set search_path = public as $$
declare n int; tid uuid;
begin
  select tournament_id into tid from public.rounds where id = p_round;
  if tid is null or not public.can_manage(tid) then raise exception 'Keine Berechtigung.'; end if;
  update public.rounds set sets_to_win = p_sets, legs_to_win = p_legs where id = p_round;
  select count(*) into n from public.matches where round_id = p_round and status in ('live', 'done');
  return n;
end $$;

create or replace function public.admin_rotate_board_token(p_board uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text := encode(gen_random_bytes(16), 'hex'); tid uuid;
begin
  select tournament_id into tid from public.boards where id = p_board;
  if tid is null or not public.can_manage(tid) then raise exception 'Keine Berechtigung.'; end if;
  insert into public.board_tokens (board_id, token) values (p_board, t)
  on conflict (board_id) do update set token = excluded.token, created_at = now();
  return t;
end $$;

-- ---------- Rechte auf Funktionen ----------
revoke all on function public.create_tournament(text, text, date, text, text), public.unlock_tournament(uuid, text),
  public.set_tournament_password(uuid, text), public.my_tournaments(), public.admin_set_create_code(text),
  public.admin_create_code_set(), public.tournament_has_password(uuid), public._check_password(text) from public, anon;
grant execute on function public.create_tournament(text, text, date, text, text), public.unlock_tournament(uuid, text),
  public.set_tournament_password(uuid, text), public.my_tournaments(), public.admin_set_create_code(text),
  public.admin_create_code_set(), public.tournament_has_password(uuid) to authenticated;
revoke all on function public._check_password(text) from authenticated;
grant execute on function public.tournament_directory() to anon, authenticated;
grant execute on function public.can_manage(uuid), public.is_manager() to anon, authenticated;
