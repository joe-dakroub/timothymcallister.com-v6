// The built site, checked against the contract the old one published.
//
// These run over `dist/static` — the files the build wrote — rather than through
// the app, because that is what gets deployed and what a visitor gets.

import test, { after } from 'node:test';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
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
  // Media only: the page's own scripts are built into `/assets/` too.
  assert.doesNotMatch(html, /<(?:img|audio|source)\b[^>]*\ssrc="\/assets\//, 'and nothing falls back to the unset media URL');
  assert.doesNotMatch(html, /url\('\/assets\//, 'nor does the hero');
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
    assert.ok(scriptsOf(html).some((file) => /^audio-player-/.test(file)), `${url} has samples and no player`);
  }
});

/**
 * Every built script a page runs: its entry and whatever that imports, as
 * file names in `dist/client/assets`. The scripts go through the build now, so
 * the player is a hashed chunk the entry imports, not a tag on the page.
 */
function scriptsOf(html) {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(path.join('dist/client/assets', file), 'utf8');
    for (const [, dep] of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) visit(dep);
  };
  for (const [, file] of html.matchAll(/<script[^>]*\ssrc="\/assets\/([^"]+\.js)"/g)) visit(file);
  return [...seen];
}

test("a concerto page shows its composer's bio when there is one to show", () => {
  // v5 rendered the composer bios block on Project Encore only, so the bio on
  // the Adolphus Hailstork page never appeared. Blocks whose composer has no
  // bio or portrait still show nothing — a name under a heading says nothing.
  const hailstork = pages.get('/concerto-offerings/adolphus-hailstork/');
  assert.match(hailstork, /<h2>About the Composer<\/h2>/);
  assert.match(hailstork, /class="composer-bio"[\s\S]*Adolphus Hailstork/);

  const adams = pages.get('/concerto-offerings/john-adams/');
  assert.doesNotMatch(adams, /About the Composer/, 'John Adams has no bio to show');
});

test("the site sends v5's security headers, and no longer publishes _headers", async () => {
  // v5 set these from a `_headers` file, which only Workers static assets read.
  // Served by the app, the file was a download and the site had none of them.
  const { app } = await import('@transclude/core/production');
  const res = await app.request('https://timothymcallister.com/biography/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(res.headers.get('content-security-policy') ?? '', /upgrade-insecure-requests/);
  assert.match(res.headers.get('content-security-policy') ?? '', /script-src 'self' 'sha256-/);
  assert.match(res.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(res.headers.get('permissions-policy') ?? '', /^camera=\(\), microphone=\(\), geolocation=\(\), /);
  assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
  // Violations are reported, and the stricter policy runs beside the enforced
  // one in report-only, so its reports come before it is enforced.
  assert.match(res.headers.get('content-security-policy') ?? '', /report-to default/);
  assert.match(res.headers.get('content-security-policy-report-only') ?? '', /require-trusted-types-for 'script'/);
  assert.equal(res.headers.get('reporting-endpoints'), 'default="/reports"');
  // Web Analytics is off, so its hosts are not allowed either.
  assert.doesNotMatch(res.headers.get('content-security-policy') ?? '', /cloudflareinsights/);

  assert.equal((await app.request('http://localhost/_headers')).status, 404);

  // Over plain HTTP — the dev server, reached from a phone at a LAN address —
  // nothing may send the page's requests to an `https://` it does not serve.
  const plain = await app.request('http://192.168.0.2:1961/biography/');
  assert.doesNotMatch(plain.headers.get('content-security-policy') ?? '', /upgrade-insecure-requests/);
  assert.match(plain.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.equal(plain.headers.get('strict-transport-security'), null);
});

test('a file from public/ says how long to keep it', async () => {
  // Served by the worker, these carried an ETag and no lifetime, so every page
  // view asked again for every font. Lighthouse listed seven on every page.
  const { app } = await import('@transclude/core/production');
  const lifetime = async (url) => (await app.request(`http://localhost${url}`)).headers.get('cache-control');

  assert.equal(await lifetime('/fonts/inter-latin.woff2'), 'public, max-age=31536000, immutable');
  assert.equal(await lifetime('/icons.svg'), 'public, max-age=86400');
  assert.equal(await lifetime('/js/view-transitions-fix.js'), 'public, max-age=86400');
  // Pages still revalidate: an edit in the CMS must show on the next visit.
  assert.match(await lifetime('/biography/') ?? '', /max-age=0/);
});

test('no link is only "More" or "here" to a screen reader', () => {
  // Lighthouse's list. The words on screen stay the editor's; a vague link
  // carries the title of what it belongs to in a visually hidden span.
  const vague = new Set(['click here', 'click this', 'go', 'here', 'information', 'learn more', 'more',
    'more info', 'more information', 'right here', 'read more', 'see more', 'start', 'this']);
  for (const [url, html] of pages) {
    for (const [, inner] of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)) {
      const words = inner.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      assert.ok(!vague.has(words), `${url} has a link that reads only "${words}"`);
    }
  }
});

test('a report is accepted and logged without its query', async () => {
  const { app } = await import('@transclude/core/production');
  const logged = [];
  const log = console.log;
  console.log = (line) => logged.push(line);
  try {
    const res = await app.request('http://localhost/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/reports+json' },
      body: JSON.stringify([{
        type: 'csp-violation',
        url: 'https://timothymcallister.com/biography/?q=secret#x',
        body: { blockedURL: 'inline', sourceFile: 'https://s.example/a.js?token=secret' },
      }]),
    });
    assert.equal(res.status, 204);

    // Only what a browser sends a report as, and nothing past the limit —
    // refused on the length it declares, before it is read.
    const post = (type, body, headers = {}) => app.request('http://localhost/reports', {
      method: 'POST', headers: { 'content-type': type, ...headers }, body,
    });
    // A form's types are the framework's CSRF guard's (403); this one reaches the handler.
    assert.equal((await post('application/json', '[]')).status, 415);
    assert.equal((await post('application/reports+json', '[]', { 'content-length': String(65 * 1024) })).status, 413);
    assert.equal((await post('application/reports+json', `["${'é'.repeat(40 * 1024)}"]`)).status, 413, 'counted in bytes');
  } finally {
    console.log = log;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /https:\/\/timothymcallister\.com\/biography\//);
  assert.match(logged[0], /https:\/\/s\.example\/a\.js/);
  assert.doesNotMatch(logged[0], /secret/);
});

test('every page is prerendered from the URL its links use', () => {
  // The framework's rules matched `/applause`, and every link is `/applause/`,
  // so only `/` was ever prerendered.
  // The rules name the shape of a page's URL — `/`, or a path ending in a
  // slash — so every page the site publishes must have that shape.
  for (const url of pages.keys()) {
    assert.ok(url === '/' || /^\/[^?#]*\/$/.test(url), `${url} is not a URL the prerender rules match`);
  }
});

test('the prerender rules run under the policy, by their hash', async () => {
  // `'inline-speculation-rules'` let them run before, and Safari reported the
  // keyword as an invalid source on every page. The rules are the same text on
  // every page, so the policy names that text by its SHA-256.
  const { app } = await import('@transclude/core/production');
  const res = await app.request('https://timothymcallister.com/biography/');
  const policy = res.headers.get('content-security-policy') ?? '';
  assert.doesNotMatch(policy, /inline-speculation-rules/);
  for (const [url, html] of pages) {
    const text = /<script type="speculationrules">([^<]*)<\/script>/.exec(html)?.[1];
    assert.ok(text, `${url} has no speculation rules`);
    const hash = createHash('sha256').update(text).digest('base64');
    assert.ok(policy.includes(`'sha256-${hash}'`), `${url}: the policy does not allow its rules (sha256-${hash})`);
  }
});

test('the menu is a dialog, and the chrome says what the audit asked', () => {
  for (const [url, html] of pages) {
    assert.match(html, /<dialog class="site-menu" id="menu"[^>]*closedby="any"/, `${url} menu`);
    assert.match(html, /<a class="skip-link" href="#site-wrapper">/, `${url} skip link`);
    assert.match(html, /<meta name="color-scheme" content="dark"/, `${url} color scheme`);
    // An empty attribute is noise: a null drops it.
    assert.doesNotMatch(html, /\s(?:target|aria-current)=""/, `${url} has an empty attribute`);
    for (const [tag] of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
      assert.match(tag, /\srel="[^"]*noopener/, `${url}: ${tag.slice(0, 80)}`);
    }
  }
});

test('below-the-fold photos wait, and no row repeats its place as JSON', () => {
  const photos = pages.get('/photos-info/');
  for (const [tag] of photos.matchAll(/<img\b[^>]*>/g)) assert.match(tag, /loading="lazy"/);
  // Nine photos, two links each, and no two links with one name.
  const names = [...photos.matchAll(/class="download-pill"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, names.length);

  const list = pages.get('/performances/');
  assert.doesNotMatch(list, /data-payload=|data-latitude=/);
  assert.match(list, /<article[^>]*\sdata-lat="/);
});

test('a concert that has happened keeps its notes and loses its links', async () => {
  const { describe } = await import('../app/lib/performances.js');
  const concert = {
    slug: 'x', title: 'Recital', location: 'Hill Auditorium',
    event_url: 'https://example.org/recital',
    ticket_url: 'Free. Contact <a href="https://example.org">example.org</a> for details',
  };
  const past = describe({ ...concert, date: '2026-09-24 19:30' }, '2026-09-25');
  assert.equal(past.eventUrl, '');
  assert.equal(past.ticketNote, 'Free. Contact example.org for details');

  const tonight = describe({ ...concert, date: '2026-09-25 19:30' }, '2026-09-25');
  assert.equal(tonight.eventUrl, 'https://example.org/recital', 'the day of the concert is not past');
  assert.match(tonight.ticketNote, /<a href="https:\/\/example.org">/);

  // And on the built pages: no past event carries a button, or a link in a note.
  for (const url of ['/', '/performances/']) {
    const events = pages.get(url).match(/<article\b[^>]*class="h-event[\s\S]*?<\/article>/g) ?? [];
    const past = events.filter((e) => !e.includes('class="upcoming-tag"'));
    assert.ok(past.length > 0, `${url} lists past concerts`);
    for (const event of past) {
      assert.doesNotMatch(event, /<a\b[^>]*class="extra-link/, `${url}: a past concert has no button`);
      assert.doesNotMatch(event, /class="extra-link[^"]*note[^"]*"[^>]*>[^]*?<a\b/, `${url}: nor a link in its note`);
    }
  }
});

test("a video's still comes from the site, never straight from YouTube", async () => {
  for (const [url, html] of pages) assert.doesNotMatch(html, /i\.ytimg\.com/, `${url} names YouTube's image host`);
  const concerto = pages.get('/concerto-offerings/john-adams/');
  assert.match(concerto, /src="\/video-stills\/[A-Za-z0-9_-]+\/[a-z]+\.(webp|jpg)"/);

  // The path fetches YouTube's stills and nothing else.
  const { app } = await import('@transclude/core/production');
  for (const path of ['/video-stills/ChiynCzpuYQ/secret.txt', '/video-stills/../x/hqdefault.jpg', '/video-stills/a/hqdefault.jpg']) {
    assert.equal((await app.request(`http://localhost${path}`)).status, 404, path);
  }
});

test('the menu marks the page you are on, and opens its group', () => {
  // Every link ends in a slash and the path the build renders does not, so
  // the two never matched and no page was ever marked.
  const current = (url) => [...pages.get(url).matchAll(/<a\b[^>]*aria-current="page"[^>]*href="([^"]+)"|<a\b[^>]*href="([^"]+)"[^>]*aria-current="page"/g)]
    .map((m) => m[1] ?? m[2]);
  assert.deepEqual(current('/biography/'), ['/biography/']);
  assert.deepEqual(current('/concerto-offerings/john-adams/'), ['/concerto-offerings/john-adams/']);
  assert.match(pages.get('/concerto-offerings/john-adams/'), /<details class="nav-group" open/);
  assert.deepEqual(current('/'), [], 'the home page is the wordmark, not a menu item');
});

test('words in brackets at the end of a menu title are a badge, whatever they say', () => {
  const html = pages.get('/');
  const tags = [...html.matchAll(/<small class="nav-tag">([^<]*)<\/small>/g)].map((m) => m[1]);
  assert.ok(tags.length > 0, 'the menu has a badge');
  assert.ok(tags.every((tag) => tag && !/^coming\b|[()]/i.test(tag)), tags.join(', '));
  const labels = [...html.matchAll(/class="nav-link[^"]*"[^>]*>([^<]*)/g)].map((m) => m[1]);
  assert.deepEqual(labels.filter((label) => /\)\s*$/.test(label)), [], 'no menu title keeps its brackets');
});

test('the recordings index has one cover for every recording, each a link to it', () => {
  const html = pages.get('/recordings/');
  const index = /<nav class="recording-index"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '';
  const links = [...index.matchAll(/<a href="#([^"]+)" data-slug="\1"/g)].map((m) => m[1]);
  const items = [...html.matchAll(/<li[^>]*class="recording-item"[^>]*id="([^"]+)"|<li[^>]*id="([^"]+)"[^>]*class="recording-item"/g)]
    .map((m) => m[1] ?? m[2]);

  assert.equal(links.length, EXPECTED.recordings);
  assert.deepEqual(links, items, 'the index lists the recordings in the order the page does');
  // Named by the cover's description, which is the recording's title.
  assert.doesNotMatch(index, /<img(?![^>]*\balt="[^"]+")[^>]*>/, 'a cover with no name');
  assert.ok(html.indexOf('class="recording-index"') < html.indexOf('class="recording-list"'), 'the index comes first');
});

test("a news entry's pictures and videos are drawn, and the home page shows the first of them", async () => {
  // Nothing here should ask YouTube: no still is found, no title is known.
  const fetched = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 404 });
  try {
    const { newsBody, newsTeaser } = await import('../app/lib/news.js');
    const source = 'Out now.\n\n![The cover](news/a1b2.jpg "Photo: Jane Doe")\n\n'
      + 'https://youtu.be/LyK8WoqHJj0\n\n[Preview video](https://www.youtube.com/watch?v=LyK8WoqHJj0)';
    const { body, videos } = await newsBody(source, 'Fuchs release');

    assert.equal(videos, 1);
    assert.match(body, /<figure class="news-embed news-image"><img src="[^"]*news\/a1b2\.jpg" srcset="[^"]+" sizes="[^"]+" alt="The cover" loading="lazy"/);
    assert.match(body, /<figcaption>Photo: Jane Doe<\/figcaption>/);
    assert.match(body, /<button class="video-facade" type="button" data-video-id="LyK8WoqHJj0" data-title="Video highlight"/);
    assert.match(body, /src="\/video-stills\/LyK8WoqHJj0\/hqdefault\.jpg"/);
    assert.match(body, /<p><a href="https:\/\/www\.youtube\.com\/watch\?v=LyK8WoqHJj0">Preview video<\/a><\/p>/,
      'a named link stays a link');

    // A picture the markdown left undescribed takes the media library's
    // description; the first entry's first picture is not lazy.
    const assets = new Map([['news/a1b2.jpg', { alt: 'Library alt' }]]);
    const plain = await newsBody('![](news/a1b2.jpg)\n\n![](news/c3d4.jpg)', 'T', { assets, eager: true });
    assert.match(plain.body, /alt="Library alt" decoding="async"/, 'described from the library, and eager');
    assert.match(plain.body, /alt="" loading="lazy"/, 'a second picture stays lazy, and an undescribed file stays decorative');
    assert.match(body, /loading="lazy"/, 'pictures are lazy unless the entry says it is first');

    // A sound, a video and a PDF from the library are each drawn as what they
    // are, and fetch nothing until they are played or followed.
    const kinds = await newsBody(
      '![Live at Hill](news/hill.mp3)\n\n![](news/clip.mp4 "Rehearsal")\n\n![Programme](downloads/programme.pdf)',
      'T',
    );
    assert.match(kinds.body, /<figure class="news-embed news-audio"><audio controls preload="none" src="[^"]*news\/hill\.mp3" aria-label="Live at Hill"><\/audio><figcaption>Live at Hill<\/figcaption>/);
    assert.match(kinds.body, /<video controls playsinline preload="none" src="[^"]*news\/clip\.mp4" aria-label="Rehearsal"><\/video><figcaption>Rehearsal<\/figcaption>/);
    assert.match(kinds.body, /<p class="news-embed news-file"><a href="[^"]*downloads\/programme\.pdf">Programme<\/a> <span class="news-file-type">PDF<\/span><\/p>/);
    assert.doesNotMatch(kinds.body, /<img/, 'none of them is drawn as a picture');
    const sound = await newsTeaser('![x](news/hill.mp3)\n\nText.', 'T');
    assert.equal(sound.media, '', 'the rotator shows no sound, which would play on unseen');

    // The rotator: the text without them, and the first one — the picture —
    // on its own.
    const teaser = await newsTeaser(source, 'Fuchs release');
    assert.doesNotMatch(teaser.body, /<figure|<img|video-facade/);
    assert.match(teaser.body, /Out now\./);
    assert.match(teaser.media, /^<figure class="news-embed news-image"><img [^>]*alt="The cover"/);
    assert.doesNotMatch(teaser.media, /video-facade/, 'one, not every one');

    const clip = await newsTeaser('https://youtu.be/LyK8WoqHJj0\n\nWatch this.', 'Clip');
    assert.match(clip.media, /<button class="video-facade"[^>]*data-video-id="LyK8WoqHJj0"/);
    assert.equal(clip.body.trim(), '<p>Watch this.</p>');
  } finally {
    globalThis.fetch = fetched;
  }

  for (const url of ['/news/', '/']) {
    assert.ok(scriptsOf(pages.get(url)).some((file) => /^video-facade-/.test(file)), `${url} loads the player`);
  }
  // Only one page runs the index, so the build folds it into that page's entry.
  assert.ok(
    scriptsOf(pages.get('/recordings/')).some((file) =>
      readFileSync(path.join('dist/client/assets', file), 'utf8').includes('.recording-index-list')),
    'the recordings page runs its index',
  );
});
