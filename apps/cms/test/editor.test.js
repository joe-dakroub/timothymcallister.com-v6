// The editor's controls, as rendered: what a field accepts, and what a refused
// save hands back. Each test that writes deletes what it made.

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '@transclude/core/production';
import { disposeLocalD1 } from '@tmc/content/d1-local';
import { db } from '../app/lib/db.js';

after(disposeLocalD1);

const ORIGIN = 'http://localhost';

const post = (path, fields) => app.request(`${ORIGIN}${path}`, {
  method: 'POST',
  headers: { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields),
});

const get = async (path) => (await app.request(`${ORIGIN}${path}`)).text();

/** The whole tag of the control named `name`, whichever element it is. */
const controlNamed = (html, name) =>
  html.match(new RegExp(`<(input|textarea|select)\\b[^>]*\\bname="${name}"[^>]*>`))?.[0] ?? '';

test('a performance whose ticket link is prose renders a control that takes prose', async () => {
  // 77 ticket links and 30 event links are sentences. As `<input type="url">`
  // the browser refused the whole form, so none of those concerts could be
  // saved; an `<input>` would also drop the one that holds a line break.
  const row = await (await db()).prepare(
    "SELECT entry_id, ticket_url FROM performances WHERE substr(ticket_url, 1, 4) <> 'http' LIMIT 1",
  ).first();
  assert.ok(row, 'the content has a prose ticket link');

  const html = await get(`/collections/performances/${row.entry_id}`);
  for (const name of ['ticket_url', 'event_url']) {
    const tag = controlNamed(html, name);
    assert.match(tag, /^<textarea\b/, `${name} is a textarea`);
    assert.doesNotMatch(tag, /type="url"/, `${name} is not a URL input`);
    assert.doesNotMatch(tag, /\b(pattern|required)=/, `${name} carries no constraint prose would fail`);
  }
  // Fields that are always URLs keep the URL control.
  assert.match(controlNamed(await get('/collections/social-links/new'), 'url'), /type="url"/);
});

test('a prose ticket link and its line break survive a save', async () => {
  const created = await post('/collections/performances/new', {
    title: 'Prose Ticket Test',
    date: '2024-05-06',
    date__time: '19:30',
    ticket_url: 'Free and open to the public\nDoors at seven',
    published: 'on',
  });
  assert.equal(created.status, 303);
  const id = Number(created.headers.get('location').match(/performances\/(\d+)/)[1]);

  const stored = await (await db()).prepare('SELECT ticket_url FROM performances WHERE entry_id = ?').bind(id).first('ticket_url');
  assert.equal(stored, 'Free and open to the public\nDoors at seven');
  assert.match(await get(`/collections/performances/${id}`), /Free and open to the public\nDoors at seven<\/textarea>/);

  await post(`/collections/performances/${id}`, { intent: 'delete' });
});

test('a refused save keeps what was typed and names the field it is about', async () => {
  const res = await post('/collections/news/new', { title: '   ', body: 'A body worth keeping.', slug: 'kept-slug' });
  assert.equal(res.status, 200);
  const html = await res.text();

  const flash = html.match(/<p class="flash err"[^>]*>([^<]*)/);
  assert.ok(flash, 'the refusal is shown');
  assert.match(flash[0], /role="alert"/);
  assert.match(flash[0], /tabindex="-1"/, 'and can take the focus the layout gives it');
  assert.match(flash[0], /id="save-error"/);
  assert.match(flash[1], /^A title is required/);
  assert.match(html, />A body worth keeping\.<\/textarea>/, 'the body comes back');
  assert.match(html, /name="slug" value="kept-slug"/, 'and the slug');

  const title = controlNamed(html, 'title');
  assert.match(title, /aria-invalid="true"/);
  assert.match(title, /aria-describedby="save-error"/);
  assert.match(title, /pattern="\.\*\\S\.\*"/, 'spaces alone are refused before they are sent');
});
