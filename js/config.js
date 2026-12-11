/* Zugangsdaten des Supabase-Projekts „dart-turnier“ (Region Frankfurt).
   Der Publishable/anon Key ist öffentlich und darf im Code stehen – die Daten schützt
   die Datenbank (Row Level Security). Niemals den Secret-/service_role-Key eintragen. */
export const SUPABASE_URL = 'https://rxzdhccpeiyykaeyhzqy.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_LFOAJwz5x1gZoSvtcStlpg_MCRBIeLP';

/* Admins melden sich mit Benutzernamen an. Intern wird daraus eine Platzhalter-Adresse
   (es werden nie Mails verschickt). Muss zur Edge Function admin-users passen. */
export const ADMIN_EMAIL_DOMAIN = 'dart-turnier.example';
