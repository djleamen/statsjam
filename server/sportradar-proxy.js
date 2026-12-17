// Server-side proxy for the Sportradar NHL API.
//
// The browser calls /api/sportradar/<path>; this handler checks <path> against
// the endpoints the app actually uses, adds the API key, and forwards the
// request. The key lives only in the server's environment
// (SPORT_RADAR_API_KEY), so it never reaches the JavaScript bundle.
//
// The same handler backs `npm run dev` (as Vite middleware, see
// vite.config.js) and `npm start` (server/index.js).

const UPSTREAM_ORIGIN = 'https://api.sportradar.com';
const API_ROOT = '/nhl/trial/v7/en';

const ID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const SEASON = '\\d{4}';

// Every endpoint src/api/nhl.js calls, relative to API_ROOT. Anything else is
// refused, so the proxy can't be used to spend the key on other APIs.
const ALLOWED_PATHS = [
  '/league/teams\\.json',
  `/teams/${ID}/profile\\.json`,
  `/players/${ID}/profile\\.json`,
  `/seasons/${SEASON}/REG/teams/${ID}/statistics\\.json`,
  `/seasons/${SEASON}/PST/standings\\.json`,
  `/series/${SEASON}/PST/schedule\\.json`,
  `/series/${ID}/teams/${ID}/statistics\\.json`,
].map((pattern) => new RegExp(`^${API_ROOT}${pattern}$`));

export const isAllowedPath = (path) => ALLOWED_PATHS.some((re) => re.test(path));

// Reads the key from the server environment. VITE_SPORT_RADAR_API_KEY is
// accepted so existing .env files keep working in development, but the client
// no longer reads it, so it is not compiled into the bundle.
export const apiKeyFromEnv = (env = process.env) =>
  env.SPORT_RADAR_API_KEY || env.VITE_SPORT_RADAR_API_KEY || '';

const sendJson = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

/**
 * Builds a Node/Connect-style handler for requests whose URL has already had
 * the /api/sportradar prefix removed (e.g. "/nhl/trial/v7/en/league/teams.json").
 *
 * Successful responses are cached briefly so several visitors (or one page
 * reading the same document twice) cost one upstream call; the trial key
 * allows about one request per second.
 */
export const createSportradarHandler = ({
  apiKey,
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 60_000,
  maxCacheEntries = 200,
  timeoutMs = 10_000,
} = {}) => {
  const cache = new Map(); // path -> { at, status, contentType, body }
  const inFlight = new Map(); // path -> Promise<entry>

  const fetchUpstream = async (path) => {
    const url = new URL(UPSTREAM_ORIGIN + path);
    url.searchParams.set('api_key', apiKey);
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'StatsJam/1.0' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      at: Date.now(),
      status: response.status,
      contentType: response.headers.get('content-type') || 'application/json',
      retryAfter: response.headers.get('retry-after'),
      body: Buffer.from(await response.arrayBuffer()),
    };
  };

  const remember = (path, entry) => {
    if (entry.status !== 200) return;
    cache.delete(path);
    cache.set(path, entry);
    while (cache.size > maxCacheEntries) cache.delete(cache.keys().next().value);
  };

  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
      return;
    }

    // Only the path is forwarded: any query string from the browser (an
    // api_key in particular) is dropped.
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!isAllowedPath(path)) {
      sendJson(res, 404, { error: 'Unknown endpoint' });
      return;
    }
    if (!apiKey) {
      sendJson(res, 503, { error: 'SPORT_RADAR_API_KEY is not set on the server' });
      return;
    }

    let entry = cache.get(path);
    if (!entry || Date.now() - entry.at >= cacheTtlMs) {
      let request = inFlight.get(path);
      if (!request) {
        request = fetchUpstream(path).finally(() => inFlight.delete(path));
        inFlight.set(path, request);
      }
      try {
        entry = await request;
      } catch (error) {
        const timedOut = error?.name === 'TimeoutError';
        sendJson(res, timedOut ? 504 : 502, {
          error: timedOut ? 'Upstream timed out' : 'Upstream request failed',
        });
        return;
      }
      remember(path, entry);
    }

    // Pass the status through (the client keys its messages off 403/404/429),
    // but not an error body: it is upstream's text, which we don't control.
    if (entry.status !== 200) {
      sendJson(res, entry.status, { error: `Sportradar returned ${entry.status}` },
        entry.retryAfter ? { 'Retry-After': entry.retryAfter } : {});
      return;
    }

    res.writeHead(200, {
      'Content-Type': entry.contentType,
      'Cache-Control': `public, max-age=${Math.floor(cacheTtlMs / 1000)}`,
    });
    res.end(req.method === 'HEAD' ? undefined : entry.body);
  };
};
