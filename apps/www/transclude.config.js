// Every path the framework needs is here, relative to `appDir` unless it says
// otherwise. `npx transclude-check` reads this too.
//
// The keys left out have defaults, and the defaults are the quiet ones: no
// proxy, no feed, no sitemap, no service worker list, no script on any page.
// See the configuration page in the docs for the whole list.

export default {
  appDir: 'app',
  routesDir: 'routes',
  elementsDir: 'elements',
  stylesheet: 'app/styles/global.css',

  // Dev and production both listen here, so this app has one port. `PORT` in the
  // environment wins.
  port: 1961,

  // Off: the layout writes the rules. Every page is a file, so every page may
  // be prerendered, but the framework matches the paths the build wrote —
  // `/applause`, with no slash — and every link on the site is `/applause/`. A
  // URL pattern matches the path exactly, so only `/` was ever prerendered and
  // the rest fell through to a prefetch. The layout lists each page at the URL
  // it publishes, from the snapshot, with `urlFor`.
  speculate: false,

  // `ignore`, not `never`. This site has published `/biography/` with the slash
  // for years, and `never` answers every one of those with a 301 — a redirect on
  // every inbound link and every bookmark. The old build's URL contract said no
  // redirects, and a migration is the wrong moment to break it.
  trailingSlash: 'ignore',

  // Signs cookies, which is what makes one usable as a session. Read it from the
  // environment: this file is yours, so where the secret lives is your decision.
  cookieSecret: globalThis.process?.env?.COOKIE_SECRET ?? null,

  // The canonical origin, and what `ctx.absolute()` resolves against. The build
  // has no request to infer it from.
  metadataBase: 'https://timothymcallister.com',
  // The sitemap lists every page at the URL the site publishes, with its
  // trailing slash. The framework builds its list from route patterns, which
  // have none, and there is no setting that adds one — `trailingSlash` is
  // `never` or `ignore`. So every path without a slash is left out, and the
  // pages are listed from the snapshot with `urlFor`, the function every link
  // on the site is built with. A page with `link_url` is a menu entry pointing
  // off-site and has no URL here; the old sitemap listed one, and it 404ed.
  sitemap: {
    hostname: 'https://timothymcallister.com',
    exclude: [/[^/]$/],
    // Imported through variables: `worker.js` imports this file, and wrangler
    // follows a literal specifier into the app's database code a second time.
    // This runs at build, in Node, where a variable resolves the same.
    entries: async () => {
      const [SNAPSHOT, DB] = ['@tmc/content/snapshot', './app/lib/db.js'];
      const { loadSnapshot, urlFor } = await import(SNAPSHOT);
      const { db } = await import(DB);
      const site = await loadSnapshot(await db());
      return [...site.pages.values()].filter((page) => !page.link_url).map((page) => ({ path: urlFor(page) }));
    },
  },

  outDir: 'dist',
  typesFile: 'app/transclude-env.d.ts',
};
