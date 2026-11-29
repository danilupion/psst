#!/bin/sh
# Mirrors the roles production's database has: an owner that owns the database and runs the migrations, and the
# server's runtime role, which owns nothing. Local development and CI only: the passwords come from compose.yaml (or
# the CI job) and are not secrets.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_pw="$PSST_OWNER_PASSWORD" -v app_pw="$PSST_APP_PASSWORD" <<'SQL'
CREATE ROLE psst_owner WITH LOGIN PASSWORD :'owner_pw';
-- The server: every request. Owns nothing; the migrations grant it exactly what it uses.
CREATE ROLE psst_app WITH LOGIN PASSWORD :'app_pw'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- `psst` for development, `psst_test` for the server's database tests, `psst_e2e` for the end-to-end run (both
-- rebuilt from the migrations on every run).
CREATE DATABASE psst OWNER psst_owner;
CREATE DATABASE psst_test OWNER psst_owner;
CREATE DATABASE psst_e2e OWNER psst_owner;
GRANT CONNECT ON DATABASE psst, psst_test, psst_e2e TO psst_app;
SQL
