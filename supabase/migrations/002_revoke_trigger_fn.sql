-- Trigger-Funktion ist nicht zum direkten Aufruf gedacht
revoke all on function public._board_token() from public, anon, authenticated;
