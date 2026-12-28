DROP TABLE IF EXISTS tmp_import;
DELETE FROM widgets WHERE weight_g IS NULL;
