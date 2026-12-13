-- =====================================================================
-- 004 – Turnier-ID statt Turnierliste
-- Jedes Turnier bekommt eine kurze, gut lesbare ID (z. B. K7P4XM).
-- Turnierleitung öffnet ein Turnier mit ID + Passwort; die bisherige
-- Auswahlliste aller Turniere entfällt, damit niemand fremde Turniere sieht.
-- Besucher können ein öffentliches Turnier per ID aufrufen.
-- =====================================================================

-- Zeichen ohne Verwechslungsgefahr (kein 0/O, 1/I/L)
create or replace function public._new_tournament_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from public.tournaments where code = c);
  end loop;
  return c;
end $$;

alter table public.tournaments add column if not exists code text;
update public.tournaments set code = public._new_tournament_code() where code is null;
alter table public.tournaments alter column code set not null;
create unique index if not exists tournaments_code_idx on public.tournaments(code);

create or replace function public._tournament_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.code is null then new.code := public._new_tournament_code(); end if;
  return new;
end $$;
drop trigger if exists tournaments_code on public.tournaments;
create trigger tournaments_code before insert on public.tournaments for each row execute function public._tournament_code();
revoke all on function public._new_tournament_code(), public._tournament_code() from public, anon, authenticated;

-- ID normalisieren: Großbuchstaben, ohne Leer-/Trennzeichen
create or replace function public._norm_code(p text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

-- Fehlversuche auch für unbekannte IDs zählen (je Gerät)
alter table public.unlock_attempts alter column tournament_id drop not null;
create index if not exists unlock_attempts_user_idx on public.unlock_attempts(user_id, at);

-- Turnier mit ID + Passwort öffnen. Liefert {ok, id} oder {ok:false, message}.
-- Unbekannte ID und falsches Passwort ergeben dieselbe Meldung (verrät nicht, ob es die ID gibt).
create or replace function public.unlock_tournament_by_code(p_code text, p_password text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare tid uuid; s public.tournament_secrets; mine int; total int;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'message', 'Keine Sitzung – bitte Seite neu laden.'); end if;
  select count(*) into mine from public.unlock_attempts where user_id = auth.uid() and at > now() - interval '10 minutes';
  if mine >= 8 then return jsonb_build_object('ok', false, 'message', 'Zu viele Fehlversuche – bitte in 10 Minuten erneut versuchen.'); end if;
  select id into tid from public.tournaments where code = public._norm_code(p_code);
  if tid is not null then
    select count(*) into total from public.unlock_attempts where tournament_id = tid and at > now() - interval '10 minutes';
    if total >= 30 then return jsonb_build_object('ok', false, 'message', 'Zu viele Fehlversuche – bitte in 10 Minuten erneut versuchen.'); end if;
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

-- Öffentliches Turnier per ID finden (Live-Ansicht für Besucher)
create or replace function public.public_tournament_by_code(p_code text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.tournaments where code = public._norm_code(p_code) and (is_public or public.can_manage(id))
$$;

-- Die Turnierliste für die Anmeldung wird nicht mehr angeboten
revoke execute on function public.tournament_directory() from public, anon, authenticated;
revoke execute on function public.unlock_tournament(uuid, text) from public, anon, authenticated;

revoke all on function public.unlock_tournament_by_code(text, text) from public, anon;
grant execute on function public.unlock_tournament_by_code(text, text) to authenticated;
grant execute on function public.public_tournament_by_code(text) to anon, authenticated;
