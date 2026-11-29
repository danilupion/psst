-- migrate:up

-- Migrations run as the database owner (psst_owner). The server connects as psst_app, which is created with the
-- database, owns nothing, and gets exactly the grants below. Migrations are forward-only: every down block is empty.

-- Only roles granted CONNECT explicitly may reach this database.
DO $$
BEGIN
  EXECUTE format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

-- Nothing is reachable through the public schema; it only holds dbmate's bookkeeping.
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Closed by default: functions and types the owner creates are not usable by PUBLIC. Every grant is explicit.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES REVOKE USAGE ON TYPES FROM PUBLIC;

CREATE SCHEMA app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO psst_app;

-- migrate:down
-- Forward-only: migrations are never rolled back. Recover by restoring a backup.
