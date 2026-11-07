// The live database's rows as INSERT statements, for filling the staging one:
//
//   node scripts/live-rows.js > /tmp/live-rows.sql
//   npm run db:staging:load -- /tmp/live-rows.sql
//
// `npm run db:staging:refresh` does both, after emptying staging. Nothing here
// writes to the live database: every query is a SELECT, through `wrangler d1
// execute --remote --json`, which signs in as `wrangler login` does.
//
// The statements are written as `dump-rows.js` writes them, for the same
// reasons — `wrangler d1 export` refuses a database with a virtual table, and
// a string holding a newline has to be a `CAST(X'…' AS TEXT)` for D1 to read
// it — and in the same order: entries parents first, then everything that
// points at an entry, then block rows after their blocks. The search index is
// not copied; the FTS triggers fill it from `entries`.

import { execFileSync } from 'node:child_process';

const DATABASE = process.env.LIVE_DB ?? 'tmc-content';
const CONFIG = 'apps/cms/wrangler.json';

/** Every row a query returns, from the live database. @param {string} sql */
function rows(sql) {
  const out = execFileSync(
    'npx',
    ['wrangler', '--config', CONFIG, 'd1', 'execute', DATABASE, '--remote', '--json', '--command', sql],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const parsed = JSON.parse(out);
  return parsed.flatMap((/** @type {any} */ result) => result.results ?? []);
}

const literal = (/** @type {unknown} */ value) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  const text = String(value);
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(text)) return `CAST(X'${Buffer.from(text, 'utf8').toString('hex')}' AS TEXT)`;
  return `'${text.replace(/'/g, "''")}'`;
};

/** @param {string} table @param {any[]} list */
const dump = (table, list) => {
  for (const row of list) {
    const columns = Object.keys(row);
    process.stdout.write(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((c) => literal(row[c])).join(', ')});\n`,
    );
  }
};

dump('entries', rows(`
  WITH RECURSIVE depth(id, d) AS (
    SELECT id, 0 FROM entries WHERE parent_id IS NULL
    UNION ALL
    SELECT e.id, depth.d + 1 FROM entries e JOIN depth ON e.parent_id = depth.id
  )
  SELECT e.* FROM entries e JOIN depth USING (id) ORDER BY depth.d, e.id`));

const tables = new Set(rows("SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name));
for (const table of [
  'site', 'assets',
  'pages', 'performances', 'recordings', 'news', 'quotes', 'premieres', 'composers_performers', 'links',
  'premiere_categories', 'producers', 'live_excerpts', 'contacts', 'social_links',
  'page_hero_quotes', 'blocks', 'block_files', 'block_photos', 'block_refs',
]) {
  // A collection with no detail table of its own has nothing to copy.
  if (tables.has(table)) dump(table, rows(`SELECT * FROM ${table} ORDER BY rowid`));
}
