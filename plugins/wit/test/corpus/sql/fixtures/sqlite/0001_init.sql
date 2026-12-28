PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT,
    created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL
);

CREATE TABLE folders (
    id INTEGER PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    parent_id INTEGER,
    FOREIGN KEY (parent_id) REFERENCES folders (id)
) STRICT;

CREATE TABLE "Tags" ("Id" INTEGER PRIMARY KEY, "Label" TEXT COLLATE NOCASE);
CREATE TABLE note_tags (note_id, tag_id, PRIMARY KEY (note_id, tag_id)) WITHOUT ROWID;

CREATE INDEX idx_notes_folder ON notes(folder_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_label ON "Tags" ("Label" COLLATE NOCASE);
