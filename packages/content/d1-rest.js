// D1 over HTTP, presented as a D1Database.
//
// The site build runs on Node, where there is no binding. Locally it reads the
// same Miniflare database the CMS writes to; in Cloudflare Workers Build it has
// no local state at all, so it reads the deployed database through Cloudflare's
// REST API.
//
// `wrangler d1 export` would have been the obvious alternative and is not
// available: it refuses any database containing a virtual table, and `entries_fts`
// is one. That is documented, not a bug, and it is why backups are Time Travel
// plus a JSON export endpoint rather than a SQL dump.
//
// Read-only on purpose. A site build that could write to production content would
// be a bug whose first symptom is in production.

const API = 'https://api.cloudflare.com/client/v4';

/**
 * @param {{ accountId: string, token: string, databaseId: string }} config
 * @returns {any} enough of a D1Database for `snapshot.js`
 */
export function d1Rest({ accountId, token, databaseId }) {
  const send = async (body) => {
    const res = await fetch(`${API}/accounts/${accountId}/d1/database/${databaseId}/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(`D1 REST ${res.status}: ${JSON.stringify(json.errors ?? json)}`);
    }
    return json.result;
  };

  const statement = (sql, params = []) => ({
    bind(...args) {
      // D1 allows 100 bound parameters. Failing here names the query; failing at
      // the API names nothing useful.
      if (args.length > 100) throw new Error(`${args.length} parameters, D1 allows 100: ${sql}`);
      return statement(sql, args);
    },
    async all() {
      return (await send({ sql, params }))[0];
    },
    async first(column) {
      const row = (await send({ sql, params }))[0].results[0] ?? null;
      return column == null ? row : row?.[column] ?? null;
    },
    async run() {
      return (await send({ sql, params }))[0];
    },
    async raw() {
      return (await send({ sql, params }))[0].results.map((row) => Object.values(row));
    },
    sql,
    params,
  });

  return {
    prepare: (sql) => statement(sql),
    batch: (statements) => send({ batch: statements.map((s) => ({ sql: s.sql, params: s.params })) }),
    async exec(sql) {
      return { count: (await send({ sql, params: [] })).length, duration: 0 };
    },
    dump() {
      throw new Error('dump() is not available over the D1 REST API.');
    },
  };
}

/**
 * The REST adapter if the environment describes one, otherwise nothing — so the
 * caller falls through to the local database.
 *
 * Workers Build sets these three as build secrets; a developer previewing the
 * live site sets them in `.env`.
 */
export function d1RestFromEnv(env = globalThis.process?.env ?? {}) {
  const { CF_ACCOUNT_ID, CF_API_TOKEN, D1_DATABASE_ID } = env;
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN || !D1_DATABASE_ID) return null;

  return d1Rest({ accountId: CF_ACCOUNT_ID, token: CF_API_TOKEN, databaseId: D1_DATABASE_ID });
}
