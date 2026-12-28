ALTER TABLE notes ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD archived_at TEXT;
ALTER TABLE notes RENAME COLUMN body TO content;
ALTER TABLE folders RENAME TO notebooks;
ALTER TABLE note_tags RENAME TO note_labels;
ALTER TABLE notes DROP COLUMN archived_at;
DROP INDEX IF EXISTS idx_notes_folder;
CREATE INDEX idx_notes_pinned_created ON notes (pinned DESC, created_at);
DROP TABLE IF EXISTS "old_cache";
