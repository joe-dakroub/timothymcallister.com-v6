// The REST path to R2, which is how a Node process reads the real bucket.

import test from 'node:test';
import assert from 'node:assert/strict';
import { r2OverS3 } from '../r2-s3.js';

/** A listing as S3 returns one, with the key encoded the way XML requires. */
const LISTING = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult>
  <IsTruncated>false</IsTruncated>
  <Contents>
    <Key>hero-images/0639-kenneth-fuchs,-jul-31-&amp;-aug-1,-2023.jpg</Key>
    <Size>1234</Size>
    <LastModified>2026-01-01T00:00:00.000Z</LastModified>
  </Contents>
</ListBucketResult>`;

test('a key with an ampersand comes back as it is named', async (t) => {
  // S3 hands back XML, so `&` in a key arrives as `&amp;`. Read raw, that became
  // the key: the object was seeded into the local bucket under a name five
  // characters longer than the real one, and every reference to it missed.
  const fetches = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    fetches.push(String(url));
    return new Response(LISTING, { status: 200 });
  });

  const bucket = r2OverS3({
    accountId: 'account', accessKeyId: 'id', secretAccessKey: 'secret', bucket: 'media',
  });
  const { objects } = await bucket.list({ prefix: 'hero-images/' });

  assert.equal(objects.length, 1);
  assert.equal(objects[0].key, 'hero-images/0639-kenneth-fuchs,-jul-31-&-aug-1,-2023.jpg');
  assert.equal(objects[0].size, 1234);
  assert.ok(fetches.length, 'it asked the bucket');
});
