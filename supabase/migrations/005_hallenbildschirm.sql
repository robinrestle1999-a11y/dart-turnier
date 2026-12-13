-- =====================================================================
-- 005 – Hallen-Bildschirm: Turnierleitung steuert, was der Bildschirm zeigt
-- screen = {mode: 'auto'|'queue'|'stage'|'stats'|'message', match: <Spiel-ID>, text: <Ansage>}
-- Gelesen wird über die öffentliche Turnierzeile (Echtzeit), geschrieben nur von der Turnierleitung.
-- =====================================================================
alter table public.tournaments add column if not exists screen jsonb not null default '{"mode": "auto"}'::jsonb;
