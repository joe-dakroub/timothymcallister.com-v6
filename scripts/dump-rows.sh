#!/bin/sh
# The local database's rows as INSERT statements, for loading the deployed one:
#
#   npm run verify            # the local database is the one that passed
#   sh scripts/dump-rows.sh > /tmp/rows.sql
#   npx wrangler --config apps/cms/wrangler.json d1 execute tmc-content --remote --file /tmp/rows.sql
#
# `wrangler d1 export` refuses a database with a virtual table in it, and there
# is no `d1 import`, so this is the load. The order is one the foreign keys
# accept as each row goes in: entries with a page before its children, then
# every table that points at an entry, then block rows after their blocks. The
# search index is not dumped — the FTS triggers fill it from `entries`.
set -eu

DB="${1:-.wrangler/state/v3/d1/miniflare-D1DatabaseObject/4b8e7faa7090f7604f612329e8f2260286aa79379f71d88e8ad7a8fa15b6d47a.sqlite}"
[ -f "$DB" ] || { echo "No database at $DB" >&2; exit 1; }

rows() { sqlite3 -batch "$DB" ".mode insert $1" "$2"; }

rows entries "
  WITH RECURSIVE depth(id, d) AS (
    SELECT id, 0 FROM entries WHERE parent_id IS NULL
    UNION ALL
    SELECT e.id, depth.d + 1 FROM entries e JOIN depth ON e.parent_id = depth.id
  )
  SELECT e.* FROM entries e JOIN depth USING (id) ORDER BY depth.d, e.id"

for table in site assets \
  pages performances recordings news quotes premieres composers_performers links \
  premiere_categories producers live_excerpts contacts social_links \
  page_hero_quotes blocks block_files block_photos block_refs; do
  # A collection with no detail table of its own has no table to dump.
  if [ -n "$(sqlite3 -batch "$DB" "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '$table'")" ]; then
    rows "$table" "SELECT * FROM $table ORDER BY rowid"
  fi
done
