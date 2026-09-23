-- Drop everything the migrations created, so they can be applied again from
-- scratch. Kept out of migrations/ so `d1 migrations apply` never runs it.
--
-- Dropped children first: a DROP TABLE with rows still referenced elsewhere
-- fails while foreign keys are on, and they are.
--
-- That is not enough on its own. SQLite treats DROP TABLE as deleting every row,
-- and `entries.parent_id` references `entries` with ON DELETE RESTRICT — so a
-- parent page can be dropped before its children and the whole reset fails with
-- `FOREIGN KEY constraint failed`. Deferring the checks to the end of the
-- transaction, by which point every table is gone, is the documented way through.
PRAGMA defer_foreign_keys = true;

DROP VIEW  IF EXISTS incoming;
DROP VIEW  IF EXISTS incoming_direct;

DROP TRIGGER IF EXISTS entries_fts_insert;
DROP TRIGGER IF EXISTS entries_fts_delete;
DROP TRIGGER IF EXISTS entries_fts_update;
DROP TABLE IF EXISTS entries_fts;

DROP TABLE IF EXISTS block_photos;
DROP TABLE IF EXISTS block_files;
DROP TABLE IF EXISTS block_refs;
DROP TABLE IF EXISTS blocks;
DROP TABLE IF EXISTS page_hero_quotes;

DROP TABLE IF EXISTS social_links;
DROP TABLE IF EXISTS contacts;
DROP TABLE IF EXISTS live_excerpts;
DROP TABLE IF EXISTS links;
DROP TABLE IF EXISTS composers_performers;
DROP TABLE IF EXISTS premiere_categories;
DROP TABLE IF EXISTS premieres;
DROP TABLE IF EXISTS quotes;
DROP TABLE IF EXISTS recordings;
DROP TABLE IF EXISTS performances;
DROP TABLE IF EXISTS pages;

DROP TABLE IF EXISTS entries;
DROP TABLE IF EXISTS assets;
DROP TABLE IF EXISTS site;

DELETE FROM d1_migrations;
