-- 011: Rechte schärfen, Plausibilitätsprüfung, Darstellung je Turnier
--  * Turnier löschen / Turnier-Passwort ändern: nur Admins oder wer das Turnier angelegt hat
--    (Helfer mit Turnier-ID + Passwort nicht mehr – ein falscher Klick am Turniertisch löscht sonst alles)
--  * counter_visit prüft Punktzahl (0–180), Seite (a/b) und Darts (1–3) auch auf dem Server
--  * Fehlversuche beim Turnier-Passwort: Sperre fürs ganze Turnier erst ab 60 statt 30 in 10 Minuten
--    (bereits angemeldete Geräte sind davon nie betroffen; neues Passwort setzen hebt die Sperre auf)
--  * tournaments.theme (Farbpalette, eigene Vereinsfarbe) + eigenes Logo je Turnier

create or replace function public.is_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.tournaments where id = t and created_by = auth.uid() and auth.uid() is not null)
$$;
revoke execute on function public.is_owner(uuid) from public, anon;
grant execute on function public.is_owner(uuid) to authenticated;

drop policy if exists t_del on public.tournaments;
create policy t_del on public.tournaments for delete using (public.is_owner(id));

create or replace function public.set_tournament_password(p_tournament uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v int;
begin
  if not public.is_owner(p_tournament) then
    raise exception 'Nur Admins oder wer das Turnier angelegt hat, dürfen das Turnier-Passwort ändern.';
  end if;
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

-- Rechte für die Oberfläche (Knöpfe ein-/ausblenden)
create or replace function public.my_rights(p_tournament uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('manage', public.can_manage(p_tournament), 'owner', public.is_owner(p_tournament), 'admin', public.is_admin())
$$;
revoke execute on function public.my_rights(uuid) from public, anon;
grant execute on function public.my_rights(uuid) to authenticated;

create or replace function public.unlock_tournament_by_code(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare tid uuid; s public.tournament_secrets; mine int; total int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Keine Sitzung – bitte Seite neu laden.'); end if;
  select count(*) into mine from public.unlock_attempts where user_id = auth.uid() and at > now() - interval '10 minutes';
  if mine >= 8 then return jsonb_build_object('ok', false, 'message', 'Zu viele Fehlversuche auf diesem Gerät – bitte in 10 Minuten erneut versuchen.'); end if;
  select id into tid from public.tournaments where code = public._norm_code(p_code);
  if tid is not null then
    select count(*) into total from public.unlock_attempts where tournament_id = tid and at > now() - interval '10 minutes';
    if total >= 60 then return jsonb_build_object('ok', false, 'message', 'Zu viele Fehlversuche für dieses Turnier – bitte in 10 Minuten erneut versuchen oder die Turnierleitung (Admin) setzt ein neues Passwort.'); end if;
    select * into s from public.tournament_secrets where tournament_id = tid;
  end if;
  if tid is null or s.password_hash is null or crypt(coalesce(p_password, ''), s.password_hash) <> s.password_hash then
    insert into public.unlock_attempts (tournament_id, user_id) values (tid, auth.uid());
    return jsonb_build_object('ok', false, 'message', 'Turnier-ID oder Passwort falsch.');
  end if;
  insert into public.tournament_access (user_id, tournament_id, version) values (auth.uid(), tid, s.password_version)
  on conflict (user_id, tournament_id) do update set version = excluded.version, created_at = now();
  return jsonb_build_object('ok', true, 'id', tid);
end $$;

create or replace function public.counter_visit(p_token text, p_visit jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.boards; m public.matches; vid uuid := (p_visit ->> 'id')::uuid; sc int := (p_visit ->> 'score')::int;
        dn int := coalesce((p_visit ->> 'darts')::int, 3); dd int := (p_visit ->> 'darts_on_double')::int; existing uuid;
begin
  b := public._board_by_token(p_token);
  select * into m from public.matches where id = (p_visit ->> 'match_id')::uuid for update;
  if m.board_id is distinct from b.id then raise exception 'Dieses Spiel ist nicht dieser Scheibe zugeteilt.'; end if;
  select id into existing from public.visits where id = vid;
  if existing is not null then
    return jsonb_build_object('ok', true, 'duplicate', true, 'sets_a', m.sets_a, 'sets_b', m.sets_b, 'legs_a', m.legs_a, 'legs_b', m.legs_b);
  end if;
  if m.status <> 'live' then raise exception 'Das Spiel läuft nicht (%).', m.status; end if;
  if sc is null or sc < 0 or sc > 180 then raise exception 'Punktzahl % ist nicht möglich (0–180).', sc; end if;
  if sc in (163, 166, 169, 172, 173, 175, 176, 178, 179) then raise exception 'Punktzahl % ist nicht möglich.', sc; end if;
  if coalesce(p_visit ->> 'side', '') not in ('a', 'b') then raise exception 'Spieler-Seite fehlt.'; end if;
  if dn not between 1 and 3 then raise exception 'Anzahl Darts % ist nicht möglich.', dn; end if;
  if dd is not null and (dd < 0 or dd > dn) then raise exception 'Darts aufs Doppel passen nicht zur Aufnahme.'; end if;
  if exists (select 1 from public.visits where match_id = m.id and seq_no = (p_visit ->> 'seq_no')::int) then
    raise exception 'Aufnahme-Nummer bereits vergeben – Spielstand wird neu geladen.' using errcode = 'P0002';
  end if;
  insert into public.visits (id, match_id, tournament_id, seq_no, side, entry_id, set_no, leg_no, visit_no, score, darts, bust, checkout, darts_on_double)
  values (vid, m.id, m.tournament_id, (p_visit ->> 'seq_no')::int, p_visit ->> 'side',
    case when p_visit ->> 'side' = 'a' then m.entry_a else m.entry_b end,
    coalesce((p_visit ->> 'set_no')::int, 1), coalesce((p_visit ->> 'leg_no')::int, 1), coalesce((p_visit ->> 'visit_no')::int, 1),
    sc, dn, coalesce((p_visit ->> 'bust')::boolean, false),
    coalesce((p_visit ->> 'checkout')::boolean, false), dd);
  perform public._recalc(m.id);
  select * into m from public.matches where id = m.id;
  return jsonb_build_object('ok', true, 'sets_a', m.sets_a, 'sets_b', m.sets_b, 'legs_a', m.legs_a, 'legs_b', m.legs_b);
end $$;

-- Darstellung
alter table public.tournaments add column if not exists theme jsonb not null default '{}'::jsonb;

create table if not exists public.tournament_logos (
  tournament_id uuid primary key references public.tournaments(id) on delete cascade,
  data text not null check (length(data) <= 400000 and data like 'data:image/%'),
  updated_at timestamptz not null default now()
);
alter table public.tournament_logos enable row level security;
drop policy if exists logo_sel on public.tournament_logos;
create policy logo_sel on public.tournament_logos for select using (public.t_visible(tournament_id));
drop policy if exists logo_adm on public.tournament_logos;
create policy logo_adm on public.tournament_logos for all using (public.can_manage(tournament_id)) with check (public.can_manage(tournament_id));
grant select on public.tournament_logos to anon, authenticated;
grant insert, update, delete on public.tournament_logos to authenticated;

-- Logo für Geräte ohne Anmeldung (Counter per QR-Code, auch bei nicht öffentlichen Turnieren)
create or replace function public.counter_logo(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare b public.boards;
begin
  b := public._board_by_token(p_token);
  return (select data from public.tournament_logos where tournament_id = b.tournament_id);
end $$;
grant execute on function public.counter_logo(text) to anon, authenticated;

-- counter_state liefert zusätzlich die Darstellung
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
      'out_mode', t.out_mode, 'input_mode', t.input_mode, 'ask_double_darts', t.ask_double_darts, 'theme', t.theme,
      'has_logo', exists (select 1 from public.tournament_logos l where l.tournament_id = t.id)),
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
