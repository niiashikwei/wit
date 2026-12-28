-- Reporting views; nothing here changes the schema.
CREATE VIEW active_users AS
    SELECT id, email FROM users WHERE last_login_at > now() - interval '30 days';

CREATE OR REPLACE VIEW order_totals (user_id, total) AS
    SELECT user_id, sum(amount_cents) FROM purchases GROUP BY user_id;

CREATE MATERIALIZED VIEW monthly_revenue AS
    SELECT date_trunc('month', placed_at) AS month, sum(amount_cents) AS total
    FROM purchases GROUP BY 1
WITH NO DATA;

CREATE TEMP TABLE tmp_ids (id bigint);
CREATE TEMPORARY TABLE IF NOT EXISTS tmp_emails (email text) ON COMMIT DROP;
CREATE LOCAL TEMPORARY TABLE tmp_batch AS SELECT * FROM users LIMIT 0;
CREATE GLOBAL TEMP TABLE tmp_global (k text);

INSERT INTO users (email, display_name) VALUES ('create table x (id int)', 'drop table users');
UPDATE users SET display_name = 'ALTER TABLE users ADD COLUMN pwned text' WHERE id = 1;
DELETE FROM purchases WHERE status = 'cancelled';
SELECT 'CREATE INDEX evil ON users (email)';

/*
CREATE TABLE commented_out (
    id int
);
ALTER TABLE users ADD COLUMN never_added int;
*/
-- DROP TABLE users;
-- CREATE INDEX users_name_idx ON users (display_name);

DO $$ BEGIN RAISE NOTICE 'CREATE TABLE in a notice'; END $$;
COMMENT ON COLUMN users.email IS 'CREATE TABLE in a comment string';
CREATE TYPE mood AS ENUM ('sad', 'ok', 'happy');
CREATE DOMAIN positive_int AS integer CHECK (VALUE > 0);
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DROP VIEW IF EXISTS stale_view;
DROP SEQUENCE IF EXISTS old_seq;
DROP FUNCTION IF EXISTS audit_trigger();
ALTER TABLE users ALTER COLUMN email SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_email_check CHECK (email <> '');
ALTER TABLE users RENAME CONSTRAINT users_email_check TO users_email_nonempty;
ALTER INDEX orders_user_id_idx RENAME TO purchases_user_id_idx;
ALTER TABLE purchases ADD CONSTRAINT purchases_status_uniq UNIQUE (id, status);
GRANT SELECT ON users TO reporting;
CREATE POLICY own_rows ON users USING (id = current_setting('app.user_id')::bigint);
