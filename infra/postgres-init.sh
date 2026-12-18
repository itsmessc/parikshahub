#!/bin/sh
set -eu
# Generated passwords are hex and owner names are a fixed allowlist.
for owner in applications exam-operations assessment results delivery; do
  name=$(printf '%s' "$owner" | tr '-' '_')
  password=$(cat "/run/owners/$owner/db-password")
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<EOSQL
CREATE ROLE $name LOGIN PASSWORD '$password';
CREATE DATABASE $name OWNER $name;
REVOKE CONNECT ON DATABASE $name FROM PUBLIC;
GRANT CONNECT ON DATABASE $name TO $name;
EOSQL
done
