// The local database's rows as INSERT statements, for loading the deployed one:
//
//   npm run verify                              # the local database is the one that passed
//   node scripts/dump-rows.js > /tmp/rows.sql
//   npx wrangler --config apps/cms/wrangler.json d1 execute tmc-content --remote --file /tmp/rows.sql
//
// `wrangler d1 export` refuses a database with a virtual table in it, and there
// is no `d1 import`, so this is the load. The order is one the foreign keys
// accept as each row goes in: entries with a page before its children, then
// every table that points at an entry, then block rows after their blocks. The
// search index is not dumped — the FTS triggers fill it from `entries`.
//
// Written here rather than with the sqlite3 shell's `.mode insert`: from 3.50
// the shell writes a string holding a newline as `unistr('…\u000a…')`, D1's
// SQLite has no `unistr()`, and the load fails as `D1_RESET_DO` with nothing to
// say which statement did it. A string with a control character in it is
// written as `CAST(X'…' AS TEXT)` instead, which every SQLite reads, and every
// statement stays on one line.

import { DatabaseSync } from 'node:sqlite';

const DB = process.argv[2]
  ?? '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/4b8e7faa7090f7604f612329e8f2260286aa79379f71d88e8ad7a8fa15b6d47a.sqlite';

const db = new DatabaseSync(DB, { readOnly: true });

const literal = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString('hex')}'`;
  const text = String(value);
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(text)) return `CAST(X'${Buffer.from(text, 'utf8').toString('hex')}' AS TEXT)`;
  return `'${text.replace(/'/g, "''")}'`;
};

const dump = (table, sql) => {
  for (const row of db.prepare(sql).all()) {
    const columns = Object.keys(row);
    process.stdout.write(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => literal(row[c])).join(', ')});\n`,
    );
  }
};

dump('entries', `
  WITH RECURSIVE depth(id, d) AS (
    SELECT id, 0 FROM entries WHERE parent_id IS NULL
    UNION ALL
    SELECT e.id, depth.d + 1 FROM entries e JOIN depth ON e.parent_id = depth.id
  )
  SELECT e.* FROM entries e JOIN depth USING (id) ORDER BY depth.d, e.id`);

const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
for (const table of [
  'site', 'assets',
  'pages', 'performances', 'recordings', 'news', 'quotes', 'premieres', 'composers_performers', 'links',
  'premiere_categories', 'producers', 'live_excerpts', 'contacts', 'social_links',
  'page_hero_quotes', 'blocks', 'block_files', 'block_photos', 'block_refs',
]) {
  // A collection with no detail table of its own has nothing to dump.
  if (exists.get(table)) dump(table, `SELECT * FROM ${table} ORDER BY rowid`);
}
