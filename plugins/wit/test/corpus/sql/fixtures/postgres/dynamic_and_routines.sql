-- Dynamic SQL, prepared statements and copies: none of these define tables.
PREPARE add_col AS SELECT 'ALTER TABLE users ADD COLUMN x int';
COPY users (id, email) TO '/tmp/users.csv' WITH (FORMAT csv);
SELECT format('CREATE TABLE %I (id int)', 'dyn_' || 1);
SELECT E'it\'s CREATE TABLE in an escape string';
SELECT $tag$DROP TABLE users;$tag$;
CREATE OR REPLACE PROCEDURE reset_counts() LANGUAGE sql AS 'TRUNCATE TABLE counts; DROP TABLE counts';
CREATE OR REPLACE FUNCTION add_col(t text) RETURNS void LANGUAGE sql
BEGIN ATOMIC
    SELECT 1;
END;
CREATE RULE no_delete AS ON DELETE TO users DO INSTEAD NOTHING;
ALTER TABLE users ALTER COLUMN email TYPE citext;
ALTER TABLE users SET SCHEMA archive;
REFRESH MATERIALIZED VIEW monthly_revenue;
