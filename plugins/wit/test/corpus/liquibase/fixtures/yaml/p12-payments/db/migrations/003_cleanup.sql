-- One raw changeset: a plain SQL file in an includeAll folder runs as it is.
DROP TABLE IF EXISTS pay.tmp_settlements;
ALTER TABLE pay.accounts DROP COLUMN opened_on;
