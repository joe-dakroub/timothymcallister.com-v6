-- Search. An external-content table, so the index stores no copy of the text and
-- the triggers keep it in step with `entries`.
--
-- `search_doc` is why the triggers only have to watch one table: it is the
-- concatenation of every searchable string for an entry, its detail-table fields
-- included, written by saveEntry and the importer. Indexing the detail tables
-- directly would mean eleven sets of triggers instead of three, and verify.js
-- re-derives every search_doc and diffs to prove there is no drift.
--
-- This replaces public/_search-index.json, which the CMS fetched over HTTP on
-- every search — 772 KB, and one deploy stale.

CREATE VIRTUAL TABLE entries_fts USING fts5(
  title,
  body,
  search_doc,
  content = 'entries',
  content_rowid = 'id',
  tokenize = 'porter unicode61'
);

CREATE TRIGGER entries_fts_insert AFTER INSERT ON entries BEGIN
  INSERT INTO entries_fts (rowid, title, body, search_doc)
  VALUES (new.id, new.title, new.body, new.search_doc);
END;

CREATE TRIGGER entries_fts_delete AFTER DELETE ON entries BEGIN
  INSERT INTO entries_fts (entries_fts, rowid, title, body, search_doc)
  VALUES ('delete', old.id, old.title, old.body, old.search_doc);
END;

CREATE TRIGGER entries_fts_update AFTER UPDATE ON entries BEGIN
  INSERT INTO entries_fts (entries_fts, rowid, title, body, search_doc)
  VALUES ('delete', old.id, old.title, old.body, old.search_doc);
  INSERT INTO entries_fts (rowid, title, body, search_doc)
  VALUES (new.id, new.title, new.body, new.search_doc);
END;
