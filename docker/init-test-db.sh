#!/bin/sh
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
    SELECT 'CREATE DATABASE ' || quote_ident('${MIND_POSTGRES_TEST_DB:-mind_test}')
    WHERE NOT EXISTS (
        SELECT FROM pg_database WHERE datname = '${MIND_POSTGRES_TEST_DB:-mind_test}'
    )\gexec
EOSQL
