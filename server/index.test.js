// Tests for the production server's static file serving. They need a build
// (npm run build), which CI runs first; without dist/ they are skipped.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createAppServer } from './index.js';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const skip = existsSync(DIST) ? false : 'dist/ not built';

let server;
let port;

before(async () => {
  if (skip) return;
  server = createAppServer({ apiKey: 'test' }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  port = server.address().port;
});

after(() => server?.close());

// Raw request, so paths like /../x reach the server without being normalised.
const get = (path) => new Promise((resolve, reject) => {
  const req = request({ port, path }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
  });
  req.on('error', reject);
  req.end();
});

test('serves index.html for client routes', { skip }, async () => {
  const res = await get('/team/123');
  assert.equal(res.status, 200);
  assert.match(res.body, /<!doctype html>/i);
});

test('never serves a file from outside dist/', { skip }, async () => {
  for (const path of [
    '/../package.json',
    '/..%2fpackage.json',
    '/%2e%2e/package.json',
    '/%2e%2e%2fpackage.json',
    '/assets/..%2f..%2fpackage.json',
    '/..%5cpackage.json',
    '//etc/passwd',
    '/%2e%2e%2f%2e%2e%2fetc%2fpasswd',
  ]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.match(res.body, /<!doctype html>/i, path);
  }
});

test('finds files added to dist/ after the server started', { skip }, async () => {
  const added = new URL('../dist/added-after-start.txt', import.meta.url);
  await get('/'); // let the server read the listing first
  await writeFile(added, 'new file');
  try {
    const res = await get('/added-after-start.txt');
    assert.equal(res.body, 'new file');
  } finally {
    await rm(added);
  }
});
