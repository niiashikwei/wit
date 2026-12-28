-- Seed data; the strings look like DDL but are only text.
INSERT INTO notes (title, content) VALUES ('How to CREATE TABLE', 'CREATE TABLE recipes (id INTEGER PRIMARY KEY, name TEXT);');
INSERT INTO notes (title, content) VALUES ('Indexes', 'CREATE UNIQUE INDEX idx ON recipes(name);');
INSERT INTO notes (title, content) VALUES ('It''s fine', 'ALTER TABLE recipes RENAME TO dishes; DROP TABLE dishes;');
INSERT INTO notes (title, content) VALUES ("double quoted", 'DROP INDEX idx');
WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 10) SELECT x FROM n;
SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE 'CREATE TABLE%';
SELECT sql FROM sqlite_schema WHERE name = 'notes';
EXPLAIN QUERY PLAN SELECT * FROM notes WHERE folder_id = 1;
SAVEPOINT before_change;
RELEASE before_change;
