DROP INDEX IF EXISTS users_email_lower_idx;
DROP TABLE IF EXISTS legacy_sessions, legacy_tokens CASCADE;
ALTER TABLE public.users DROP COLUMN IF EXISTS locale;

CREATE UNLOGGED TABLE import_staging (
    line_no int,
    payload jsonb
);
CREATE INDEX ON import_staging (line_no);
