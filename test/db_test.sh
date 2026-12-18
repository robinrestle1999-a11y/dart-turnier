#!/usr/bin/env bash
# Datenbank-Tests: legt eine frische Test-Datenbank an, spielt Schema + Tests ein.
# Benötigt einen lokalen Postgres (Standard: Socket /tmp/pgsock2, Port 5434).
set -euo pipefail
cd "$(dirname "$0")/.."
H=${PGHOST:-/tmp/pgsock2}; P=${PGPORT:-5434}
PSQL="psql -h $H -p $P -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "drop database if exists dart_test" -c "create database dart_test"
$PSQL -d dart_test -f test/stub.sql
for f in supabase/migrations/*.sql; do $PSQL -d dart_test -f "$f"; done
$PSQL -d dart_test -f test/db_test.sql
$PSQL -d dart_test -f test/db_test_abruf.sql
echo "Datenbank-Tests: alle bestanden"
