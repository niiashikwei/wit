CREATE TABLE audit_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_name text NOT NULL,
    changed_by integer REFERENCES users,
    changed_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);

CREATE OR REPLACE FUNCTION audit_trigger() RETURNS trigger AS $$
BEGIN
    -- CREATE TABLE audit_shadow (id int);
    INSERT INTO audit_log (table_name) VALUES (TG_TABLE_NAME);
    EXECUTE 'ALTER TABLE ' || quote_ident(TG_TABLE_NAME) || ' ADD COLUMN audited boolean';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION make_archive() RETURNS void
LANGUAGE plpgsql AS $body$
BEGIN
    CREATE TABLE IF NOT EXISTS archive (id int);
    DROP TABLE IF EXISTS archive_old;
END
$body$;

CREATE TRIGGER users_audit AFTER UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION audit_trigger();
