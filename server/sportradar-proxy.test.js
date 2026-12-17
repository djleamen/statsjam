import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { apiKeyFromEnv, createSportradarHandler, isAllowedPath } from './sportradar-proxy.js';
import { createAppServer } from './index.js';

const ROOT = '/nhl/trial/v7/en';
const TEAM = '583ec825-fb46-11e1-82cb-f4ce4684ea4c';
const OTHER = '583ec773-fb46-11e1-82cb-f4ce4684ea4c';

// Minimal stand-in for http.ServerResponse.
const fakeResponse = () => {
  const res = { status: 0, headers: {}, body: undefined };
  res.writeHead = (status, headers = {}) => {
    res.status = status;
    Object.assign(res.headers, headers);
    return res;
  };
  res.end = (body) => {
    res.body = body === undefined ? undefined : String(body);
  };
  return res;
};

const fakeFetch = (respond) => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(new URL(url));
    const { status = 200, body = '{"ok":true}', headers = {} } = respond(calls.length) ?? {};
    return new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } });
  };
  return { fetchImpl, calls };
};

const call = async (handler, url, method = 'GET') => {
  const res = fakeResponse();
  await handler({ method, url }, res);
  return res;
};

test('allows exactly the endpoints the client uses', () => {
  for (const path of [
    '/league/teams.json',
    `/teams/${TEAM}/profile.json`,
    `/players/${TEAM}/profile.json`,
    `/seasons/2026/REG/teams/${TEAM}/statistics.json`,
    '/seasons/2025/PST/standings.json',
    '/series/2025/PST/schedule.json',
    `/series/${TEAM}/teams/${OTHER}/statistics.json`,
  ]) {
    assert.ok(isAllowedPath(ROOT + path), path);
  }

  for (const path of [
    '/nhl/production/v7/en/league/teams.json',
    `${ROOT}/games/${TEAM}/pbp.json`,
    `${ROOT}/teams/${TEAM}/../../league/teams.json`,
    `${ROOT}/teams/not-an-id/profile.json`,
    `${ROOT}/league/teams.json/extra`,
    '/nba/trial/v8/en/league/teams.json',
  ]) {
    assert.ok(!isAllowedPath(path), path);
  }
});

test('adds the key server-side and drops the browser query string', async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({ body: '{"teams":[]}' }));
  const handler = createSportradarHandler({ apiKey: 'server-key', fetchImpl });

  const res = await call(handler, `${ROOT}/league/teams.json?api_key=attacker&x=1`);

  assert.equal(res.status, 200);
  assert.equal(res.body, '{"teams":[]}');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].origin, 'https://api.sportradar.com');
  assert.equal(calls[0].pathname, `${ROOT}/league/teams.json`);
  assert.deepEqual([...calls[0].searchParams], [['api_key', 'server-key']]);
});

test('refuses unknown paths and non-GET methods without calling upstream', async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({}));
  const handler = createSportradarHandler({ apiKey: 'k', fetchImpl });

  assert.equal((await call(handler, `${ROOT}/games/${TEAM}/pbp.json`)).status, 404);
  assert.equal((await call(handler, `${ROOT}/league/teams.json`, 'POST')).status, 405);
  assert.equal(calls.length, 0);
});

test('answers 503 when no key is configured', async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({}));
  const handler = createSportradarHandler({ apiKey: '', fetchImpl });

  const res = await call(handler, `${ROOT}/league/teams.json`);
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

test('caches successful responses and shares concurrent requests', async () => {
  const { fetchImpl, calls } = fakeFetch(() => ({}));
  let now = 1_000;
  const realNow = Date.now;
  Date.now = () => now;
  try {
    const handler = createSportradarHandler({ apiKey: 'k', fetchImpl, cacheTtlMs: 60_000 });
    const url = `${ROOT}/teams/${TEAM}/profile.json`;

    const [a, b] = await Promise.all([call(handler, url), call(handler, url)]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(calls.length, 1);

    now += 59_000;
    await call(handler, url);
    assert.equal(calls.length, 1);

    now += 2_000;
    await call(handler, url);
    assert.equal(calls.length, 2);
  } finally {
    Date.now = realNow;
  }
});

test('passes error statuses through without upstream bodies, and does not cache them', async () => {
  const { fetchImpl, calls } = fakeFetch((n) => (n === 1
    ? { status: 429, body: 'upstream text api_key=server-key', headers: { 'retry-after': '2' } }
    : {}));
  const handler = createSportradarHandler({ apiKey: 'server-key', fetchImpl });
  const url = `${ROOT}/league/teams.json`;

  const limited = await call(handler, url);
  assert.equal(limited.status, 429);
  assert.equal(limited.headers['Retry-After'], '2');
  assert.ok(!limited.body.includes('server-key'));

  assert.equal((await call(handler, url)).status, 200);
  assert.equal(calls.length, 2);
});

test('maps network failures to 502', async () => {
  const handler = createSportradarHandler({
    apiKey: 'k',
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  assert.equal((await call(handler, `${ROOT}/league/teams.json`)).status, 502);
});

test('reads SPORT_RADAR_API_KEY, falling back to the old VITE_ name', () => {
  assert.equal(apiKeyFromEnv({ SPORT_RADAR_API_KEY: 'a', VITE_SPORT_RADAR_API_KEY: 'b' }), 'a');
  assert.equal(apiKeyFromEnv({ VITE_SPORT_RADAR_API_KEY: 'b' }), 'b');
  assert.equal(apiKeyFromEnv({}), '');
});

test('app server routes /api/sportradar to the proxy and serves the SPA', async (t) => {
  const { fetchImpl, calls } = fakeFetch(() => ({ body: '{"teams":[]}' }));
  const server = createAppServer({ apiKey: 'server-key', fetchImpl });
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const api = await fetch(`${base}/api/sportradar${ROOT}/league/teams.json`);
  assert.equal(api.status, 200);
  assert.deepEqual(await api.json(), { teams: [] });
  assert.equal(calls[0].searchParams.get('api_key'), 'server-key');

  assert.equal((await fetch(`${base}/api/sportradar/anything-else`)).status, 404);

  // Static files and SPA fallback need a build; skip that part without one.
  let html;
  try {
    html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  } catch {
    t.diagnostic('dist/ not built; skipping static checks');
    return;
  }
  const page = await fetch(`${base}/team/${TEAM}`);
  assert.equal(page.status, 200);
  assert.equal(await page.text(), html);
  assert.equal((await fetch(`${base}/..%2f..%2fpackage.json`)).headers.get('content-type'), 'text/html; charset=utf-8');

  const asset = readdirSync(new URL('../dist/assets', import.meta.url)).find((f) => f.endsWith('.js'));
  const js = await fetch(`${base}/assets/${asset}`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('cache-control'), /immutable/);
  assert.ok(!(await js.text()).includes('server-key'));
});

test('a bundle built with only the VITE_ key set does not contain it', { skip: !process.env.CHECK_BUNDLE }, async () => {
  // Run manually: CHECK_BUNDLE=1 after `VITE_SPORT_RADAR_API_KEY=canary-key npm run build`.
  const dir = new URL('../dist/assets/', import.meta.url);
  for (const file of readdirSync(dir)) {
    assert.ok(!(await readFile(new URL(file, dir), 'utf8')).includes('canary-key'), file);
  }
});
