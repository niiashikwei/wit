BEGIN TRANSACTION;
CREATE TABLE attachments_new (
    id INTEGER PRIMARY KEY,
    note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    size_bytes INTEGER CHECK (size_bytes >= 0),
    mime TEXT DEFAULT 'application/octet-stream'
);
INSERT INTO attachments_new (id, note_id, file_name) SELECT id, note_id, file_name FROM attachments;
DROP TABLE attachments;
ALTER TABLE attachments_new RENAME TO attachments;
CREATE INDEX attachments_note ON attachments (note_id);
COMMIT;
