CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated INTEGER
);
CREATE TABLE `sync_state` (`device` TEXT NOT NULL, `cursor` BLOB, [last_seen] REAL);
CREATE INDEX "idx_sync_device" ON "sync_state" ("device");
