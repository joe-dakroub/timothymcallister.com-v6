// The CMS in a real browser, against a throwaway copy of the database.
//
// The unit suite posts forms straight at the handlers, which proves the model
// and says nothing about the page: a drag, a dialog, a picker or a menu is
// client code no POST reaches. These drive it the way an editor does.
//
// Three things keep a run from touching anything real:
//
// - The database is a fresh copy of `.wrangler/state` in `.tmc-e2e-state`, made
//   for each file, so every file starts from the same content and the
//   development database is never written.
// - The server starts with an empty environment. `apps/cms/.env` carries R2
//   credentials, and with them an upload in development goes to the live media
//   bucket; without them `media()` falls back to Miniflare's local, empty one.
// - No Maps key, so `place-autocomplete` hides itself and the venue fields are
//   the control, which is what the test fills.
//
// Chrome is the installed one (`channel: 'chrome'`), so nothing is downloaded.

import { spawn } from 'node:child_process';
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP, '../..');
const STATE = path.join(REPO, '.tmc-e2e-state');
const PORT = 1991;

export const BASE = `http://localhost:${PORT}`;

/**
 * A dev server on a fresh copy of the database.
 *
 * @returns {Promise<() => Promise<void>>} stops it
 */
export async function startCms() {
  const from = path.join(REPO, '.wrangler/state');
  if (!existsSync(from)) throw new Error('No local database. Run `npm run db:migrate && npm run import` first.');
  // Something already answering here would be tested in place of this copy.
  if (await fetch(`${BASE}/pages`).then(() => true, () => false)) {
    throw new Error(`Port ${PORT} is already in use. Stop whatever is on it first.`);
  }
  rmSync(STATE, { recursive: true, force: true });
  cpSync(from, STATE, { recursive: true });

  const bin = await which('transclude-dev');
  const child = spawn(process.execPath, [bin], {
    cwd: APP,
    // Only what the server needs to start. See the note at the top.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), TMC_STATE_DIR: STATE },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });

  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/pages`)).ok) break;
    } catch {}
    if (child.exitCode !== null) throw new Error(`The CMS did not start:\n${output}`);
    await new Promise((r) => setTimeout(r, 250));
    if (i === 119) throw new Error(`The CMS did not answer in 30s:\n${output}`);
  }

  return async () => {
    // The whole group: the dev server runs workerd as a child of its own.
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    await new Promise((r) => setTimeout(r, 300));
  };
}

async function which(name) {
  for (const dir of String(process.env.PATH).split(path.delimiter)) {
    const file = path.join(dir, name);
    if (existsSync(file)) return file;
  }
  throw new Error(`${name} is not on PATH. Run through npm, which puts node_modules/.bin there.`);
}

/**
 * A browser and one page on it that records every error it sees: an uncaught
 * exception, a console error, and a failed response, by URL. `errors()` is what
 * each test checks last.
 */
export async function openBrowser({ width = 1400, height = 1000 } = {}) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    viewport: { width, height },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const seen = [];
  page.on('pageerror', (e) => seen.push(`exception: ${e.message}`));
  // A failed load is recorded from its response, which names the URL; the
  // console's own line for it does not.
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) seen.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => { if (r.status() >= 400) seen.push(`${r.status()} ${r.url()}`); });

  return {
    browser,
    page,
    /** Everything recorded since the last call. */
    errors() {
      return seen.splice(0);
    },
    close: () => browser.close(),
  };
}

/** Clicks Save & Publish and waits for the editor to come back. */
export async function save(page) {
  await Promise.all([
    page.waitForURL(/\/collections\/[^/]+\/\d+/),
    page.locator('button[form="entry-form"]').click(),
  ]);
  await page.waitForLoadState('domcontentloaded');
}

/** Presses a submit button that saves and reloads the editor (block operations). */
export async function submitAndWait(page, locator) {
  const before = page.url();
  await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), locator.click()]);
  return before;
}

/**
 * Drags with the pointer from the centre of one element to a point on another.
 * Real mouse events, in steps, as a person would — which is what the page tree
 * and the block list listen for.
 */
export async function drag(page, from, to, { x = 0.5, y = 0.5 } = {}) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await to.scrollIntoViewIfNeeded();
  const b = await to.boundingBox();
  await page.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 12 });
  await page.mouse.up();
}

/** Accepts the next `confirm()` and returns what it asked. */
export function acceptNextDialog(page) {
  return new Promise((resolve) => {
    page.once('dialog', async (d) => {
      const text = d.message();
      await d.accept();
      resolve(text);
    });
  });
}

/** A small PNG on disk, for an upload. Each call is a different image. */
export function tinyPng(name = 'e2e') {
  // 1x1, with the colour varied so each file's bytes differ.
  const base = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const file = path.join(tmpdir(), `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  writeFileSync(file, Buffer.from(base, 'base64'));
  return file;
}
