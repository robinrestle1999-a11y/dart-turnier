-- Minimaler Nachbau der Supabase-Umgebung für lokale Tests
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into auth.users values
 ('00000000-0000-0000-0000-00000000000a', 'robin@dart-turnier.example'),
 ('00000000-0000-0000-0000-00000000000b', 'gesperrt@dart-turnier.example'),
 ('00000000-0000-0000-0000-00000000000c', 'fremd@dart-turnier.example') on conflict do nothing;
