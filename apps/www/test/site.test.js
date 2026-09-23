// The built site, checked against the contract the old one published.
//
// These run over `dist/static` — the files the build wrote — rather than through
// the app, because that is what gets deployed and what a visitor gets.

import test, { after } from 'node:test';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { EXPECTED } from '../../../packages/importer/verify.js';

const ROOT = 'dist/static';

// One test asks the built app for a page, which starts the local database; its
// workerd is a child process and would hold the run open after the last test.
after(disposeLocalD1);

const pages = (() => {
  const out = new Map();
  const walk = (dir, url) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full, `${url}${name}/`);
      else if (name === 'index.html') out.set(url, readFileSync(full, 'utf8'));
    }
  };
  walk(ROOT, '/');
  return out;
})();

test('every page the site publishes is a file', () => {
  // 29 pages, less the one that is an off-site link and the two unpublished.
  assert.equal(pages.size, 26);
  assert.ok(pages.has('/'), 'the home page');
  assert.ok(pages.has('/concerto-offerings/john-adams/'), 'a nested page keeps its ancestors');
  assert.ok(!pages.has('/john-adams/'), 'and is not reachable without them');
});

test('every page carries the site name in its title', () => {
  for (const [url, html] of pages) {
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
    assert.match(title, /Timothy McAllister, Concert Saxophonist/, `${url} has no site name`);
    if (url !== '/') assert.notEqual(title, 'Timothy McAllister, Concert Saxophonist', `${url} has no page name`);
  }
});

test('the menu is on every page', () => {
  for (const [url, html] of pages) {
    const links = html.match(/class="nav-link/g) ?? [];
    assert.ok(links.length >= 20, `${url} has only ${links.length} menu links`);
  }
});

test('no page carries a broken attribute from content', () => {
  for (const [url, html] of pages) {
    // Smartypants running over raw HTML in a content field produced
    // `href=”http://…”`, which no browser follows.
    assert.doesNotMatch(html, /href=[”“]/, `${url} has curly quotes around an href`);
    // Every href is a URL, a path, or a query — the old build put prose in some.
    for (const [, href] of html.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)) {
      assert.match(href, /^(https?:\/\/|\/|\?|#|mailto:|tel:)/, `${url} links to ${href.slice(0, 40)}`);
    }
  }
});

test('the performance list is complete and dated in the venue’s own time', () => {
  const html = pages.get('/performances/');
  // Tracks the content tree, which still grows until cutover — read from the
  // importer's `EXPECTED`, which a reload updates, rather than written twice.
  assert.equal((html.match(/class="performance-item"/g) ?? []).length, EXPECTED.performances);
  // 19:30 at the venue is 7:30 PM on the page, whatever timezone built it.
  assert.match(html, /<span class="time">7:30 PM<\/span>/);
});

test('images are asked for by key, resized on the way out', () => {
  const html = pages.get('/');
  assert.match(html, /cdn-cgi\/image\/[^"']*\/hero-images\//, 'the hero is resized');
  assert.doesNotMatch(html, /src="\/assets\//, 'and nothing falls back to the unset media URL');
});

test('the sitemap lists every page', () => {
  const sitemap = readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  assert.equal((sitemap.match(/<loc>/g) ?? []).length, pages.size);
});

test('the canonical link and the sitemap use the URL the site publishes', () => {
  // Every link on the site is `/applause/`, with the slash. The canonical and the
  // sitemap were built from the request path, which has none — so they told
  // crawlers to move off URLs indexed for years, onto ones that are duplicates.
  for (const [url, html] of pages) {
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
    assert.equal(canonical, `https://timothymcallister.com${url}`, `the canonical on ${url}`);
  }

  const listed = [...readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => new URL(m[1]).pathname);
  assert.deepEqual(listed.sort(), [...pages.keys()].sort(), 'the sitemap lists every page, and only them');
});

test('every page with something to play loads the player', () => {
  // Tier 2 compares words, links and images, not scripts, so the concerto pages
  // lost `audio-player.js` and nothing said so: fifteen pages of live excerpts
  // whose play buttons did nothing.
  for (const [url, html] of pages) {
    if (!/\sdata-url="/.test(html)) continue;
    assert.match(html, /<script[^>]*src="\/js\/audio-player\.js"/, `${url} has samples and no player`);
  }
});

test("a concerto page shows its composer's bio when there is one to show", () => {
  // v5 rendered the composer bios block on Project Encore only, so the bio on
  // the Adolphus Hailstork page never appeared. Blocks whose composer has no
  // bio or portrait still show nothing — a name under a heading says nothing.
  const hailstork = pages.get('/concerto-offerings/adolphus-hailstork/');
  assert.match(hailstork, /<h3>About the Composer<\/h3>/);
  assert.match(hailstork, /class="composer-bio"[\s\S]*Adolphus Hailstork/);

  const adams = pages.get('/concerto-offerings/john-adams/');
  assert.doesNotMatch(adams, /About the Composer/, 'John Adams has no bio to show');
});

test("the site sends v5's security headers, and no longer publishes _headers", async () => {
  // v5 set these from a `_headers` file, which only Workers static assets read.
  // Served by the app, the file was a download and the site had none of them.
  const { app } = await import('@transclude/core/production');
  const res = await app.request('http://localhost/biography/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(res.headers.get('content-security-policy') ?? '', /script-src 'self' 'inline-speculation-rules'/);
  assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(res.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');

  assert.equal((await app.request('http://localhost/_headers')).status, 404);
});
