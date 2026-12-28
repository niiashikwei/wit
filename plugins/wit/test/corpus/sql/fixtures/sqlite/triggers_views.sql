CREATE TRIGGER notes_touch AFTER UPDATE ON notes
BEGIN
    UPDATE notes SET pinned = pinned WHERE id = NEW.id;
    -- CREATE TABLE IF NOT EXISTS shadow (id);
END;

CREATE TRIGGER IF NOT EXISTS notes_cleanup AFTER DELETE ON notes
FOR EACH ROW
BEGIN
    DELETE FROM note_labels WHERE note_id = OLD.id;
    SELECT CASE WHEN OLD.id IS NULL THEN RAISE(ABORT, 'DROP TABLE notes') END;
END;

CREATE VIEW IF NOT EXISTS recent_notes AS SELECT id, title FROM notes ORDER BY created_at DESC LIMIT 50;
CREATE TEMP VIEW tmp_view AS SELECT 1;
CREATE TEMP TABLE scratch (id INTEGER);
CREATE TEMPORARY TABLE IF NOT EXISTS scratch2 (k TEXT, v TEXT);
CREATE VIRTUAL TABLE notes_fts USING fts5(title, content);
CREATE VIRTUAL TABLE IF NOT EXISTS geo USING rtree(id, minx, maxx);
INSERT INTO settings (key, value) VALUES ('migration', 'CREATE TABLE settings2 (id INTEGER)');
INSERT OR REPLACE INTO settings VALUES ('schema', 'ALTER TABLE notes ADD COLUMN hidden INTEGER', 0);
UPDATE settings SET value = 'DROP INDEX idx_notes_pinned_created' WHERE key = 'last';
DELETE FROM settings WHERE key = 'stale';
SELECT 'CREATE INDEX nope ON notes (title)' AS x;
/* ALTER TABLE notes RENAME TO notes_old; */
-- ALTER TABLE notes DROP COLUMN title;
ATTACH DATABASE 'cache.db' AS cache;
DROP VIEW IF EXISTS recent_notes;
DROP TRIGGER IF EXISTS notes_touch;
REINDEX notes;
VACUUM;
ANALYZE notes;
PRAGMA table_info(notes);
