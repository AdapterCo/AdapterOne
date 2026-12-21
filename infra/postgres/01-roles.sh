#!/bin/sh
# Runs once on an empty data directory (docker-entrypoint-initdb.d). Creates the schema owner and the
# least-privileged application role (NOBYPASSRLS). Passwords come from Docker secrets, never from Git.
set -eu
OWNER_PW="$(cat /run/secrets/pg_owner_password)"
APP_PW="$(cat /run/secrets/pg_app_password)"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$OWNER_PW" -v app_pw="$APP_PW" <<'SQL'
CREATE ROLE adapter_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'owner_pw';
CREATE ROLE adapter_app   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';
CREATE DATABASE adapter OWNER adapter_owner;
REVOKE ALL ON DATABASE adapter FROM PUBLIC;
GRANT CONNECT ON DATABASE adapter TO adapter_app;
SQL
